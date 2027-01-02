import { Link } from 'react-router'
import './ExploreShared.css'
import './Apps.css'
import './TruongCam.css'
import './DesktopApp.css'

const MAC_INSTALLER = 'macOS 14 or later (Apple silicon)'
const WINDOWS_INSTALLER = 'Windows 10 version 1809 or later (x64)'

const macDownload = (title, requirement = MAC_INSTALLER, file = `${title}-macOS.dmg`) => ({
    platform: 'macos', label: 'macOS', file, requirement,
    instructions: `Open the DMG and drag ${title} into Applications. If macOS blocks the first launch, choose Open Anyway in System Settings under Privacy & Security.`,
})
const windowsDownload = (title, requirement = WINDOWS_INSTALLER) => ({
    platform: 'windows', label: 'Windows', file: `${title}-Windows-Setup.exe`, requirement,
    instructions: 'Run the setup file and follow the installer. If SmartScreen appears, choose More info, then Run anyway.',
})

const APPS = {
    truongflix: {
        title: 'TruongFlix',
        intro: 'Turn the movies, shows, and music on your drives into one library. Host it from your own computer, then watch in the app, in a browser, or on your TV, and pick up where you left off.',
        platforms: 'Mac, Windows, and Linux',
        downloads: [
            macDownload('TruongFlix', 'macOS 15 or later (Apple silicon)'),
            windowsDownload('TruongFlix', 'Windows 10 or later (x64)'),
            {
                platform: 'linux', label: 'Linux', file: 'TruongFlix-Linux-x64.AppImage', requirement: 'x64 computer',
                instructions: 'Allow the AppImage to run as a program, then open it. ARM64 and DEB versions are on GitHub.',
            },
        ],
        setup: 'On first launch, add your media folders. GitHub also has a standalone server and apps for Android TV, Google TV, Fire TV, and Roku.',
        features: [
            'Browse by genre, actor, or release year, with posters, cast, and episodes grouped by season.',
            'Give each viewer a profile with its own history, recommendations, PIN, and choice of folders.',
            'Play media with scene previews, subtitle search, skip intro, chapters, and a sleep timer.',
            'Share a code to watch together, with play, pause, and seek kept in step.',
            'Listen to albums, artists, and playlists with a queue you can rearrange and synced lyrics.',
            'Watch from a browser on your home network, or set up remote access with Tailscale.',
            'Add your own IPTV playlists for live TV, and launch games from a separate library on Windows.',
        ],
        screenshotSize: [1024, 576],
        hero: ['home', 'Home', 'Sprite Fright above a Continue Watching row with the time left in each movie', [1024, 678]],
        screens: [
            ['episodes', 'Episode guide', 'Caminandes episode guide with a resume point in the second episode', [1024, 704]],
            ['music', 'Music and queue', 'The Open Goldberg Variations playing with the rest of the album queued', [1024, 704]],
            ['watch-together', 'Watch Together', 'Two profiles watching Wing It! together with a party code beside the player'],
            ['roku', 'TruongFlix on Roku', 'Roku home screen with Agent 327 featured above Continue Watching'],
        ],
        screenshotNote: <>Captured in the web player and a Roku simulator. Blender Open Movies artwork and frames © Blender Foundation | studio.blender.org, shared under <a href="https://studio.blender.org/remixing/">Creative Commons licenses</a>, generally CC BY. <a href="https://studio.blender.org/films/agent-327/pages/about/">Agent 327: Operation Barbershop</a> is CC BY-ND. Wing It! by Blender Studio, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. The Open Goldberg Variations performed by Kimiko Ishizaka.</>,
    },
    truongphoto: {
        title: 'TruongPhoto',
        intro: 'A private photo and video library for the folders already on your drives. Search by what’s in a photo, see people and places, and browse from your phone. The AI runs on your computer.',
        platforms: 'Mac and Windows',
        downloads: [macDownload('TruongPhoto'), windowsDownload('TruongPhoto')],
        setup: 'Add folders from your drives to build the library. AI models download only when you turn them on in Settings.',
        features: [
            'Browse photos, camera RAW files, and videos in one timeline while the originals stay in place.',
            'Keep RAW and JPEG pairs, bursts, and Live Photos stacked together, and find lookalikes to clean up.',
            'Search by subject, people, text in photos, or camera settings, all offline.',
            'Ask for photos in your own words with the optional Ask AI assistant, then refine the results.',
            'See geotagged photos on an offline map with place names.',
            'Give family members profiles with their own folders, and open the library on a phone over Wi-Fi or Tailscale.',
        ],
        hero: ['timeline', 'Photo timeline', 'Date-grouped library with mountain, sunset, and waterfall photos'],
        screens: [
            ['lightbox', 'Photo viewer', 'Mountain photo with a histogram, camera, lens, and exposure details'],
            ['ask-ai', 'Ask AI', 'Ask AI results for snowy mountains at sunset'],
            ['search', 'Search and filters', 'Search results for sunset over mountains with camera, lens, and date filters'],
            ['settings-ai', 'Local AI models', 'Settings with a choice of text recognition and assistant models'],
        ],
        screenshotNote: 'Captured in the Windows app with photos from the public galleries.',
    },
    truongcleaner: {
        title: 'TruongCleaner',
        intro: 'See what’s inside System Data on your Mac, from snapshots to app caches and developer files. Review what can be cleaned and send selected files to the Trash by default.',
        platforms: 'Mac',
        downloads: [macDownload('TruongCleaner', 'macOS 26 or later (Apple silicon)', 'TruongCleaner.dmg')],
        setup: 'Start with a scan to review cleanup candidates. Full Disk Access is optional and lets the app inspect additional locations.',
        features: [
            'Break down System Data into snapshots, purgeable space, Spotlight files, and other storage categories.',
            'Review app caches, logs, and unfinished downloads by category before cleaning.',
            'Find Xcode build data, simulators, package caches, and project build folders in the Developer view.',
            'Explore the largest folders and files with the interactive Space Lens chart.',
            'Review large or older files, and remove an app together with the files it left behind.',
            'Skip anything in use or protected, and put items back from the cleanup history.',
        ],
        screenshotSize: [1210, 792],
        hero: ['overview', 'Storage overview', 'Macintosh HD storage breakdown with storage details and recommendations', [1024, 674]],
        screens: [
            ['smartclean', 'Smart Clean', 'Cleanup candidates grouped by category with sizes and selection checkboxes'],
            ['systemdata', 'System Data', 'Storage breakdown with entries for snapshots, Spotlight, and swap'],
            ['developer', 'Developer storage', 'Xcode build data and a list of simulators'],
            ['spacelens', 'Space Lens', 'Sunburst chart showing the largest folders in a directory'],
        ],
        screenshotNote: 'Captured in the macOS app.',
    },
    truongpaper: {
        title: 'TruongPaper',
        intro: 'Play live wallpapers and rotating photos behind your desktop icons. Browse the Ian Truong Photography library and Steam Workshop, or make your own wallpaper in the Creator.',
        platforms: 'Mac and Windows',
        downloads: [macDownload('TruongPaper', 'macOS 14.2 or later (Apple silicon)'), windowsDownload('TruongPaper')],
        setup: <>Photos come from the <Link to="/apps/photo-api">Photo API</Link> and need no account. Steam sign-in is only needed to download from the Workshop.</>,
        features: [
            'Shuffle photos from all public galleries, featured picks, or chosen albums without repeats, sized for your displays.',
            'Search and download from Steam Workshop, or import your own folders and videos.',
            'Design a live wallpaper from images, video, text, shapes, and particles, with keyframes and effects that follow music.',
            'Play Wallpaper Engine scenes, videos, and web wallpapers. Application wallpapers require Windows.',
            'Set a wallpaper or playlist for each display, or span one across them.',
            'Pause during games, on battery, or when the screen locks.',
        ],
        hero: ['library', 'Wallpaper library', 'Library with a rotating photo wallpaper and three live wallpapers'],
        screens: [
            ['photography', 'Photography', 'Rotating photo wallpaper with its source, timing, and transition settings'],
            ['creator', 'Creator', 'Wallpaper editor with layers, a sunset canvas, and a timeline'],
            ['workshop', 'Steam Workshop', 'Workshop search results for mountain wallpapers'],
            ['properties', 'Wallpaper properties', 'Playback speed, volume, and color settings for one wallpaper'],
        ],
        screenshotNote: 'Captured in the Windows app. Workshop wallpapers belong to their creators.',
    },
    truongsync: {
        title: 'TruongSync',
        intro: 'Import a shoot from your camera card, add GPS coordinates from a GPX track, and back everything up to the cloud or an external drive.',
        platforms: 'Mac and Windows',
        downloads: [macDownload('TruongSync'), windowsDownload('TruongSync')],
        setup: 'Choose a library folder and set up your import and backup profiles. The installers include rclone and ExifTool.',
        features: [
            'Detect camera cards, check free space, and sort RAW files, JPEGs, and videos into folders by shoot date.',
            'Verify every file before an original leaves the card, and queue the next card while one imports.',
            'Match capture times to GPX tracks and preview the route before writing GPS coordinates.',
            'Back up to Google Drive, OneDrive, Dropbox, or your own rclone remote, then check the copies.',
            'Back up external drives when they are plugged in or on a schedule.',
            'Restore missing files, with anything unverified flagged for you to review.',
        ],
        hero: ['import', 'SD card import', 'Camera card with two shoot dates and a folder for each'],
        screens: [
            ['geotag', 'GPS tagging', 'Photos matched to a GPX track on a map'],
            ['cloud-backup', 'Cloud backup', 'Photo library folder checked against its cloud copy'],
            ['external-drives', 'External drive backup', 'Connected backup drive that is up to date'],
            ['activity', 'Activity', 'History of an import, a cloud sync, and a drive backup'],
        ],
        screenshotNote: 'Captured in the Windows app.',
    },
    truongstream: {
        title: 'TruongStream',
        intro: 'Use a supported Canon, Sony, Nikon, or Fujifilm camera as a webcam over USB or HDMI, with exposure, focus, and color controls beside the live view.',
        platforms: 'Mac and Windows',
        downloads: [macDownload('TruongStream', 'macOS 14.2 or later (Apple silicon)'), windowsDownload('TruongStream')],
        setup: 'Connect a supported camera over USB or plug in an HDMI capture card, then choose your video source. On Windows, set the camera to PC Remote or PTP.',
        features: [
            'Control shutter speed, aperture, ISO, white balance, and focus from the app, in sync with the camera’s dials.',
            'Tap the live view to focus, or switch between One-Shot and continuous autofocus.',
            'Capture uncompressed HDMI video up to 4K, alone or with USB camera controls active.',
            'Apply 10 built-in color presets or your own .cube LUT, with a before and after split.',
            'Send video to calls with the Windows 11 virtual camera, or to OBS with the local stream or Clean Output on Mac and Windows.',
            'Canon EOS R7 has been tested on hardware. Sony, Nikon, and Fujifilm camera protocols are also implemented.',
        ],
        screenshotSize: [1024, 652],
        hero: ['camera-controls', 'Camera controls', 'Canon EOS R7 live view beside exposure, white balance, and focus controls'],
        screens: [
            ['color', 'Color and LUTs', 'Color preset, intensity, mirror, and crop controls'],
            ['before-after', 'Before and after', 'Split view comparing the original picture with a cinematic color preset'],
            ['tap-to-focus', 'Tap to focus', 'Focus point placed on a face in the live view'],
            ['hdmi-output', 'HDMI and output', '4K HDMI input, output resolution, and virtual camera settings'],
        ],
        screenshotNote: 'Captured with a simulated camera feed.',
    },
    truongclips: {
        title: 'TruongClips',
        intro: 'Keep the last few minutes of your screen and audio ready. Press a shortcut or say “Clip that” to save what just happened, then trim it and share it.',
        platforms: 'Mac and Windows',
        downloads: [macDownload('TruongClips', 'macOS 14.2 or later (Apple silicon)'), windowsDownload('TruongClips', 'Windows 10 version 21H2 or later (x64)')],
        setup: 'On a Mac, allow Screen Recording, System Audio, Microphone, and Input Monitoring when asked. Voice commands are off until you turn them on.',
        features: [
            'Save up to the last hour with Instant Replay, or record a whole session from a game or display.',
            'Keep game, voice chat, system, and microphone audio on separate tracks.',
            'Save clips with your own shortcuts or voice phrases, recognized on your computer.',
            'Trim, crop, add captions, place your facecam, and stitch clips into a montage.',
            'Copy a clip for Discord at 10, 25, or 50 MB while the original stays unchanged.',
            'Organize clips with collections, tags, favorites, and search.',
        ],
        hero: ['clips', 'Clip library', 'Library of saved clips with thumbnails, tags, and dates'],
        screens: [
            ['editor', 'Editor', 'Clip editor with a trim timeline, audio mix, and crop options'],
            ['recorder', 'Recorder', 'Instant Replay and screen recording controls'],
            ['quick-share', 'Quick Share', 'Sharing a clip under a chosen size limit'],
            ['commands', 'Commands', 'Voice and keyboard commands for saving clips'],
        ],
        screenshotNote: 'Captured in the Windows app. Clips from Sintel and Big Buck Bunny © Blender Foundation, CC BY 3.0.',
    },
    truongcode: {
        title: 'TruongCode',
        intro: 'Plan, edit, and review code with AI agents, from a desktop app or your terminal. Pick a project and a model, then ask a question or hand over a task.',
        platforms: 'Mac and Windows',
        downloads: [macDownload('TruongCode', 'Apple silicon Mac'), windowsDownload('TruongCode', 'x64, with an ARM64 installer on GitHub')],
        setup: 'Connect a model provider and open a project folder. Your chosen provider receives the prompts and context you share. Terminal downloads are on GitHub.',
        features: [
            'Let agents explore a codebase in read-only mode, or edit files and run commands with your permission.',
            'Choose models from Anthropic, OpenAI, and compatible providers, with saved favorites.',
            'Move sessions between the desktop and terminal, with local history, search, and forks.',
            'Open project files in tabs and select lines to send to the agent.',
            'Keep working while a command runs in the background, then inspect its output.',
            'Review every change as a diff, and undo edits with local Git snapshots.',
        ],
        hero: ['workbench', 'Project workbench', 'New session beside the project file tree'],
        screens: [
            ['file-tabs', 'File tabs', 'TypeScript file open in a tab with syntax highlighting'],
            ['review', 'Change review', 'List of changed files beside the selected diff'],
            ['models', 'Model picker', 'Model list with reasoning levels, context limits, and prices'],
            ['commands', 'Command palette', 'Command palette with actions, files, and settings'],
        ],
        screenshotNote: 'Captured in the Windows app.',
    },
    truongchat: {
        title: 'TruongChat',
        intro: 'Private voice, text, and screen sharing for groups of up to 10 people. Everyone’s computer connects directly to the others, so there is no central server.',
        platforms: 'Mac and Windows',
        downloads: [macDownload('TruongChat'), windowsDownload('TruongChat')],
        setup: 'Choose a name, then create a group or paste an invite link from a friend.',
        features: [
            'Encrypt messages, files, voice, and video end to end.',
            'Sync messages when people come back online, and search the full history on your own computer.',
            'Talk in voice channels with noise suppression, push-to-talk, and a soundboard.',
            'Share a screen or window at up to 4K and 60 fps, with sound.',
            'Organize a group with text and voice channels, pinned messages, replies, and files.',
        ],
        hero: ['chat', 'Group chat', 'Group chat with two members planning a hike'],
        screens: [
            ['voice', 'Voice channels', 'Voice channel with two people connected'],
            ['screen-share', 'Screen sharing', 'Voice channel while a member shares their screen'],
            ['share-picker', 'Share picker', 'Choosing a screen or window, quality, and sound'],
            ['get-started', 'Get started', 'Welcome screen to create or join a group'],
        ],
        screenshotNote: 'Captured in the Windows app with a sample group.',
    },
    truongfiles: {
        title: 'TruongFiles',
        intro: 'A file manager with split panes, tabs, and fast search. Browse local folders, network shares, archives, and cloud accounts in one window, with tools for previews and conversions built in.',
        platforms: 'Mac and Windows',
        downloads: [],
        setup: 'Installers aren’t available yet. Until then, the guide on GitHub explains how to build TruongFiles from source.',
        features: [
            'Split the window, drag files between panes, and return to the same tabs on the next launch.',
            'Search by name, size, date, or text inside files.',
            'Compare files before replacing them, undo renames and moves, and preview batch renames.',
            'Press Space to preview pictures, camera RAW, PDFs, audio, and video, or convert them offline.',
            'Open ZIP, 7z, RAR, and TAR archives like folders.',
            'Compare two folders, find duplicates, and see what fills a drive.',
            'Connect Google Drive, OneDrive, Dropbox, S3, SFTP, and other remote storage.',
        ],
        hero: ['split-panes', 'Split panes', 'Two folders side by side with tabs and file details'],
        screens: [
            ['quick-preview', 'Quick preview', 'Full-size preview of a wildflower photo'],
            ['storage', 'Storage usage', 'Treemap showing which folders use the most space'],
            ['editor-terminal', 'Editor and terminal', 'Markdown file in the editor above a terminal'],
            ['convert', 'Convert files', 'Converting a photo to WebP with quality and size options'],
        ],
        screenshotNote: 'Captured in the Windows app with sample files.',
    },
    truonglauncher: {
        title: 'TruongLauncher',
        intro: 'One place to install, open, and update every Truong app. See your version beside the newest one, and update several apps at once.',
        platforms: 'Mac and Windows',
        downloads: [macDownload('TruongLauncher'), windowsDownload('TruongLauncher')],
        setup: 'TruongLauncher finds the Truong apps you already have. Install the rest from its Apps page.',
        features: [
            'See every app for Mac, Windows, and iPhone in one list, with installed and newest versions.',
            'Install, open, and update apps, or select several and update them together.',
            'Check every download before anything on your computer changes.',
            'Update closed apps automatically while you’re away.',
            'Uninstall an app and choose whether to keep its settings and data.',
            'Download the iPhone apps to a folder you choose.',
        ],
        hero: ['apps', 'Apps', 'List of apps with installed and newest versions'],
        screens: [
            ['updates', 'Updates', 'Two selected apps ready to update'],
            ['installing', 'Installing', 'App installing with a progress bar in the list'],
            ['iphone-website', 'Windows and iPhone apps', 'Windows app, iPhone downloads, and the website in the app list'],
            ['uninstall', 'Uninstall', 'Uninstall question that keeps settings unless selected'],
        ],
        screenshotNote: 'Captured in the Windows app.',
    },
    truongradar: {
        title: 'TruongRadar',
        intro: 'See which side a new game sound comes from. TruongRadar shows sound on screen for Deaf and hard-of-hearing players and leaves your playback settings alone.',
        platforms: 'Windows',
        downloads: [windowsDownload('TruongRadar', 'Windows 11, or Windows 10 version 22H2 (x64)')],
        setup: 'Start your game, choose it under Listen to, then select Start radar. Check the game publisher’s rules before playing with an overlay.',
        features: [
            'Highlight new sounds, even while a louder steady sound keeps playing.',
            'Show cues as center arcs, screen edges, or a mini radar, over the game or in a separate window.',
            'Listen to one game or to everything on a playback device. Per-app capture requires Windows 11.',
            'Adjust the size, color, outline, and persistence of each cue.',
            'Save a profile for each game and pause with a keyboard shortcut.',
            'Stereo shows left and right. Front and rear cues need a game that sends surround sound.',
        ],
        screenshotSize: [1024, 679],
        hero: ['radar', 'Center arcs', 'Radar controls with a preview of a sound cue on the left'],
        screens: [
            ['edges', 'Screen edges', 'Sound cue along the left edge of the preview'],
            ['mini', 'Mini radar', 'Compact circular radar with a cue at the lower left'],
            ['source', 'Audio source', 'Audio source and direction controls'],
            ['guide', 'Surround setup', 'Steps to check surround output and compare it with a familiar scene'],
        ],
        screenshotNote: 'Captured in the Windows app using its silent demos.',
    },
}

const DEVICES = {
    Mac: 'your Mac',
    Windows: 'your Windows computer',
    'Mac and Windows': 'your Mac or Windows computer',
    'Mac, Windows, and Linux': 'your Mac, Windows, or Linux computer',
}

function getPlatform({ userAgentData, platform, userAgent, maxTouchPoints }) {
    const platformName = userAgentData?.platform || platform
    // iPadOS can advertise a Mac desktop user agent in Safari.
    if (userAgentData?.mobile || /android|iphone|ipad|ipod|mobile/i.test(`${platformName} ${userAgent}`)
        || (/mac/i.test(platformName) && maxTouchPoints > 1)) return 'mobile'
    if (/^mac/i.test(platformName) || (!platformName && /macintosh/i.test(userAgent))) return 'macos'
    if (/^win/i.test(platformName) || (!platformName && /windows/i.test(userAgent))) return 'windows'
    // Linux downloads here are x64 builds.
    if (/^linux/i.test(platformName) && !/arm|aarch/i.test(`${platform} ${userAgent}`)) return 'linux'
    return 'other'
}

export default function DesktopApp({ moduleId }) {
    const app = APPS[moduleId]
    const repository = `https://github.com/iant4093/${app.title}`
    const assets = `/apps/${moduleId}`
    const platform = getPlatform(navigator)
    const download = app.downloads.find(option => option.platform === platform)
    const downloadUrl = file => `${repository}/releases/latest/download/${file}`
    const { screenshotSize = [1024, 640] } = app
    const [heroFile, heroCaption, heroAlt, [heroWidth, heroHeight] = screenshotSize] = app.hero
    const released = app.downloads.length > 0
    const availability = !released ? `Coming soon for ${app.platforms}.`
        : platform === 'mobile' ? `Visit this page on ${DEVICES[app.platforms]} to download.`
            : `Available for ${app.platforms}.`

    return (
        <div className="explore-page apps-page desktop-app-page animate-fade-in pt-[74px]">
            <div className="cam-shell">
                <Link to="/apps" state={{ restoreScroll: '/apps' }} className="explore-back">← All apps</Link>
                <header className="cam-hero">
                    <div className="cam-hero-copy">
                        <div className="cam-title"><img src={`${assets}/icon.png`} alt="" width="56" height="56" /><h1>{app.title}</h1></div>
                        <p className="cam-intro">{app.intro}</p>
                        {!download && <p className="desktop-app-availability">{availability}</p>}
                        <div className="cam-actions">
                            {download && <a className="cam-button cam-button-primary" href={downloadUrl(download.file)}>Download for {download.label} <span aria-hidden="true">↓</span></a>}
                            <a className="cam-button" href={repository} target="_blank" rel="noreferrer">View on GitHub <span aria-hidden="true">↗</span></a>
                        </div>
                        {released && <p className="cam-install-note">
                            {download && <>{download.requirement} · </>}
                            <a href="#installation">How to install</a>
                        </p>}
                    </div>
                    <figure className="cam-hero-visual">
                        <img className="desktop-app-hero-image" src={`${assets}/${heroFile}.webp`} alt={heroAlt} width={heroWidth} height={heroHeight} fetchPriority="high" />
                        <figcaption>{heroCaption}</figcaption>
                    </figure>
                </header>
                <section className="cam-features" aria-labelledby="app-features-title">
                    <h2 id="app-features-title">Features</h2>
                    <ul className="cam-feature-list">{app.features.map((feature, index) => <li key={feature}><span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><p>{feature}</p></li>)}</ul>
                </section>
                <section className="cam-screenshots" aria-labelledby="app-gallery-title">
                    <h2 id="app-gallery-title">Screenshots</h2>
                    <div className="cam-gallery">
                        {app.screens.map(([file, title, description, [width, height] = screenshotSize]) => (
                            <figure key={file}>
                                <div className="cam-screen-mat"><img src={`${assets}/${file}.webp`} alt={description} width={width} height={height} loading="lazy" /></div>
                                <figcaption>{title}</figcaption>
                            </figure>
                        ))}
                    </div>
                    <p className="desktop-app-note">{app.screenshotNote} <a href={`${repository}#screenshots`} target="_blank" rel="noreferrer">More screenshots ↗</a></p>
                </section>
                <section id="installation" className="cam-install" aria-labelledby="app-install-title">
                    <h2 id="app-install-title">Installation</h2>
                    <div className="desktop-app-instructions">
                        {app.downloads.map(option => (
                            <section key={option.platform}>
                                <h3>{option.label}</h3>
                                <p className="desktop-app-note">
                                    {option.requirement}
                                    {platform !== 'mobile' && <> · <a href={downloadUrl(option.file)}>{option.label} installer</a></>}
                                </p>
                                <p>{option.instructions}</p>
                            </section>
                        ))}
                        <p className="desktop-app-note">{app.setup}</p>
                        <a className="cam-guide" href={`${repository}#${released ? 'install' : 'build-and-test'}`} target="_blank" rel="noreferrer">{released ? 'Full installation guide' : 'Build guide'} ↗</a>
                    </div>
                </section>
            </div>
        </div>
    )
}
