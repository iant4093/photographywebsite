"""Read the app list and app pages from the normal site's own source.

The normal site keeps this text in JavaScript objects. Reading those same
objects means an app added there appears here with no second copy to edit.
"""

import re
from functools import lru_cache

from . import config


class AppDataError(ValueError):
    """The source no longer looks the way this reader expects. CI catches this."""


_SPACE = re.compile(r"(?:\s+|//[^\n]*|/\*.*?\*/)*", re.DOTALL)
_KEY = re.compile(r"[A-Za-z_$][\w$]*")
_NAME = re.compile(r"[A-Za-z_$][\w$.]*")
_NUMBER = re.compile(r"-?\d+(?:\.\d+)?")
_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "0": "\0", "\n": ""}


class Call(tuple):
    """A function call in the source: (name, arguments)."""


class _Reader:
    def __init__(self, text, position, names):
        self.text, self.position, self.names = text, position, names

    def skip(self):
        self.position = _SPACE.match(self.text, self.position).end()

    def peek(self):
        self.skip()
        return self.text[self.position:self.position + 1]

    def take(self, character):
        if self.peek() != character:
            line = self.text.count("\n", 0, self.position) + 1
            raise AppDataError(f"expected {character!r} on line {line}")
        self.position += 1

    def many(self, close, read):
        items = []
        while self.peek() != close:
            items.append(read())
            if self.peek() != close:
                self.take(",")
        self.take(close)
        return items

    def value(self):
        character = self.peek()
        if character == "{":
            self.take("{")
            return dict(self.many("}", self.pair))
        if character == "[":
            self.take("[")
            return self.many("]", self.value)
        if character in "'\"`" and character:
            return self.string()
        if character == "<":
            return self.markup()
        number = _NUMBER.match(self.text, self.position)
        if number:
            self.position = number.end()
            return float(number[0]) if "." in number[0] else int(number[0])
        name = _NAME.match(self.text, self.position)
        if not name:
            raise AppDataError(f"unexpected {character!r}")
        self.position = name.end()
        if self.peek() == "(":
            self.take("(")
            arguments = self.many(")", self.value)
            return arguments[0] if name[0] == "Object.freeze" else Call((name[0], arguments))
        constants = {"true": True, "false": False, "null": None, "undefined": None, **self.names}
        if name[0] not in constants:
            raise AppDataError(f"unknown name {name[0]}")
        return constants[name[0]]

    def pair(self):
        if self.peek() in "'\"":
            key = self.string()
        else:
            key = _KEY.match(self.text, self.position)
            if not key:
                raise AppDataError("expected a property name")
            self.position = key.end()
            key = key[0]
        self.take(":")
        return key, self.value()

    def string(self):
        quote = self.text[self.position]
        self.position += 1
        output = []
        while True:
            character = self.text[self.position:self.position + 1]
            if not character:
                raise AppDataError("text has no closing quote")
            self.position += 1
            if character == quote:
                return "".join(output)
            if character == "\\":
                escaped = self.text[self.position]
                self.position += 1
                if escaped == "u":
                    output.append(chr(int(self.text[self.position:self.position + 4], 16)))
                    self.position += 4
                else:
                    output.append(_ESCAPES.get(escaped, escaped))
            elif quote == "`" and self.text.startswith("${", self.position - 1):
                raise AppDataError("text is calculated")
            else:
                output.append(character)

    def markup(self):
        """A short JSX fragment, as its plain text."""
        depth, output = 0, []
        while True:
            tag = re.compile(r"<(/?)[^<>]*?(/?)>").match(self.text, self.position)
            if tag:
                depth += -1 if tag[1] else 0 if tag[2] else 1
                self.position = tag.end()
                if depth == 0:
                    return re.sub(r"\s+", " ", "".join(output)).strip()
            else:
                if self.position >= len(self.text):
                    raise AppDataError("markup has no end")
                output.append(self.text[self.position])
                self.position += 1


def read_constant(text, name):
    """The value of ``const <name> = ...`` in a JavaScript file."""
    names = {key: value for key, value in re.findall(r"^const ([A-Z_]+) = '([^'\n]*)'$", text, re.MULTILINE)}
    found = re.search(rf"^(?:export )?const {re.escape(name)} = ", text, re.MULTILINE)
    if not found:
        raise AppDataError(f"{name} is missing")
    return _Reader(text, found.end(), names).value()


def _source(path):
    return (config.RELEASE / path).read_text(encoding="utf-8")


def _installer(kind, arguments, page):
    """The normal page's macDownload() and windowsDownload() helpers."""
    title = arguments[0]
    requirement = arguments[1] if len(arguments) > 1 and arguments[1] else None
    if kind == "macDownload":
        return {
            "label": "macOS", "file": arguments[2] if len(arguments) > 2 else f"{title}-macOS.dmg",
            "requirement": requirement or read_constant(page, "MAC_INSTALLER"),
            "instructions": f"Open the DMG and drag {title} into Applications. If macOS blocks the first launch, choose Open Anyway in System Settings under Privacy & Security.",
        }
    if kind == "windowsDownload":
        return {
            "label": "Windows", "file": f"{title}-Windows-Setup.exe",
            "requirement": requirement or read_constant(page, "WINDOWS_INSTALLER"),
            "instructions": "Run the setup file and follow the installer. If SmartScreen appears, choose More info, then Run anyway.",
        }
    raise AppDataError(f"unknown helper {kind}")


@lru_cache(maxsize=1)
def categories():
    """[{id, title, modules: [...]}] exactly as the normal Apps page lists them."""
    groups = read_constant(_source("src/utils/appModules.js"), "APP_CATEGORIES")
    for group in groups:
        for module in group["modules"]:
            if not re.fullmatch(r"[a-z0-9-]+", module["id"]) or not module["title"]:
                raise AppDataError("an app has no usable id or title")
    return groups


@lru_cache(maxsize=1)
def details():
    """{app id: {intro, features, downloads, setup, screens, ...}} for every app with its own page."""
    found = {}
    desktop = _source("src/pages/DesktopApp.jsx")
    for app_id, app in read_constant(desktop, "APPS").items():
        app["downloads"] = [
            _installer(*item, desktop) if isinstance(item, Call) else item for item in app["downloads"]
        ]
        app["screens"] = [app["hero"], *app["screens"]]
        found[app_id] = app
    phone = _source("src/pages/PhotoApp.jsx")
    shared = read_constant(phone, "sharedFeatures")
    for app_id, app in read_constant(phone, "APPS").items():
        found[app_id] = {
            **app, "features": [*app["features"], *shared], "phone": True,
            "screens": [
                ["processed-viewer", "Before and after", app["comparison"]],
                ["input-library", "Input library", "Input library with photos from the selected Files folder"],
                ["output-library", "Output library", "Output library with saved processed photos"],
                ["model-settings", "Processing settings", app["settingsAlt"]],
                ["detail-comparison", app["detail"], app["detailAlt"]],
            ],
        }
    camera = _source("src/pages/TruongCam.jsx")
    intro = re.search(r'<p className="cam-intro">([^<]+)</p>', camera)
    found["truongcam"] = {
        "title": "TruongCam", "intro": intro[1].strip() if intro else "", "phone": True,
        "features": read_constant(camera, "features"),
        "screens": [["camera", "Camera", "Camera screen in TruongCam"],
                    *([name, title, f"{title} screen in TruongCam"] for name, title in read_constant(camera, "screens"))],
    }
    return found


def support_email():
    return read_constant(_source("src/components/LegalPage.jsx"), "SUPPORT_EMAIL")


@lru_cache(maxsize=1)
def explore_options():
    """{mode: [{id, label, detail}]} with the names the normal Explore pages use."""
    page = _source("src/pages/Explore.jsx")
    options = {
        mode: read_constant(page, name)
        for mode, name in (("color", "COLOR_OPTIONS"), ("time", "TIME_OPTIONS"), ("season", "SEASON_OPTIONS"))
    }
    # The exposure list shares its file with functions, so read only its text.
    exposure = _source("src/utils/exposure.js")
    options["exposure"] = []
    for group, label, body in re.findall(r"id: '(\w+)',\s+label: '([^']+)',.*?options: \[(.*?)\n        \]", exposure, re.DOTALL):
        for option, name, detail in re.findall(r"id: '(\w+)', label: '([^']+)', detail: '([^']+)'", body):
            options["exposure"].append({"id": f"{group}:{option}", "group": label, "label": name, "detail": detail})
    if not options["exposure"]:
        raise AppDataError("the exposure choices changed")
    return options


@lru_cache(maxsize=1)
def explore_modules():
    """[{id, path, title, detail, summary}] in the normal Explore page's order."""
    modules = read_constant(_source("src/utils/exploreModules.js"), "EXPLORE_MODULES")
    if not modules or not all(module["path"].startswith("/explore/") and module["title"] and module["detail"] for module in modules):
        raise AppDataError("the Explore modules changed")
    return modules


@lru_cache(maxsize=1)
def app_drawings():
    """{app id: line drawing} from the normal Apps page. "" is the one it uses for every other app."""
    page = _source("src/pages/Apps.jsx")
    drawings = dict(re.findall(r"id === '([a-z0-9-]+)' \? \(\s*(<svg.*?</svg>)", page, re.DOTALL))
    last = re.search(r"\) : \(\s*(<svg.*?</svg>)\s*\)}", page, re.DOTALL)
    if len(drawings) < 5 or not last or any(re.search(r"[{}]|\son[A-Z]", drawing) for drawing in (*drawings.values(), last[1])):
        raise AppDataError("the app drawings changed")
    return {name: re.sub(r"\s+", " ", drawing) for name, drawing in {**drawings, "": last[1]}.items()}
