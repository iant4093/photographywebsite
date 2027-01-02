import { Link } from 'react-router'
import { APP_CATEGORIES, APP_MODULES } from '../utils/appModules'
import { handlePointerTilt } from '../utils/pointerTilt'
import { saveVerticalScroll } from '../utils/scroll'
import './ExploreShared.css'
import './Apps.css'

function AppArt({ id }) {
    return (
        <div className={`app-module-art app-module-art--${id}`} aria-hidden="true">
            {id === 'web-editor' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="24" y="20" width="192" height="120" rx="2" />
                    <path d="M24 40h192M166 40v100M36 30h3m7 0h3m7 0h3" />
                    <rect x="38" y="54" width="114" height="72" />
                    <circle cx="120" cy="74" r="9" />
                    <path d="m38 111 32-33 26 27 17-15 39 36M178 62h26m-26 22h26m-26 22h26" />
                    <circle cx="187" cy="62" r="3" /><circle cx="198" cy="84" r="3" /><circle cx="184" cy="106" r="3" />
                </svg>
            ) : id === 'truongroom' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <path d="M35 132V28h170v104H35Zm0-104 32 25h106l32-25M67 53v55h106V53M35 132l32-24m106 0 32 24" />
                    <rect x="85" y="66" width="70" height="28" /><path d="m85 94 21-19 17 14 13-10 19 15" />
                </svg>
            ) : id === 'truongnoiser' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="32" y="28" width="176" height="104" rx="2" />
                    <path d="M120 28v104m-78-18 26-27 22 14 20-22m20 35 26-27 22 14 20-22M45 46h2m12 11h2m18-12h2m18 19h2M48 77h2m45 38h2m-28 9h2" />
                    <circle cx="166" cy="58" r="10" />
                </svg>
            ) : id === 'truongscaler' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="32" y="76" width="70" height="56" rx="2" />
                    <path d="m32 121 21-21 17 14 13-10 19 17M124 28h84v84m-84 0 84-84M167 28h41v41" />
                    <circle cx="81" cy="91" r="6" />
                </svg>
            ) : id === 'truongflix' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="32" y="30" width="176" height="100" rx="2" />
                    <path d="m107 61 32 19-32 19V61ZM44 116h152" />
                    <circle cx="76" cy="116" r="3" fill="currentColor" />
                </svg>
            ) : id === 'truongphoto' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <path d="M42 108H28V24h158v14m0 80v18H46V40h140v18" />
                    <path d="m46 122 40-35 24 19 22-16 34 28" />
                    <circle cx="115" cy="67" r="9" />
                    <circle cx="181" cy="86" r="26" />
                    <path d="m200 105 19 19m-54-34 10-9 9 8 7-6 12 10" />
                </svg>
            ) : id === 'truongsync' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <path d="M37 28h46l17 17v82H37V28Zm15 8v18m10-18v18m10-18v18m10-15v15M52 106h33" />
                    <rect x="157" y="62" width="50" height="65" rx="3" />
                    <path d="M157 108h50m-39 10h4M113 70h31m-8-8 8 8-8 8m8 16h-31m8-8-8 8 8 8" />
                </svg>
            ) : id === 'truongcleaner' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <circle cx="92" cy="80" r="49" />
                    <path d="M92 31v49l-34 35m34-35h49M108 47a36 36 0 0 1 20 19M156 54h46m-46 26h36m-36 26h46" />
                </svg>
            ) : id === 'photo-api' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="29" y="27" width="182" height="106" rx="2" />
                    <path d="m92 62-23 18 23 18m56-36 23 18-23 18m-17-45-22 54" />
                </svg>
            ) : id === 'truongpaper' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="32" y="22" width="176" height="104" rx="2" />
                    <path d="M32 110h176M42 110l47-45 27 25 25-23 50 43M112 126l-6 16m22-16 6 16m-44 0h60" />
                    <circle cx="165" cy="49" r="10" />
                </svg>
            ) : id === 'truongstream' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="33" y="35" width="174" height="82" rx="30" />
                    <circle cx="120" cy="76" r="29" />
                    <circle cx="120" cy="76" r="19" />
                    <circle cx="173" cy="62" r="4" />
                    <path d="M56 76h12m-12 9h12m45 32v20m14-20v20m-38 0h62" />
                </svg>
            ) : id === 'truongcode' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="32" y="26" width="176" height="108" rx="2" />
                    <path d="M32 46h176M44 36h3m7 0h3m7 0h3M82 72 62 90l20 18m30-36 20 18-20 18m44 0h32" />
                </svg>
            ) : id === 'truongclips' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="32" y="26" width="176" height="76" rx="2" />
                    <path d="m110 48 26 16-26 16V48ZM32 118h176v18H32v-18Zm12-8v34m92-34v34" />
                    <path d="M56 127h8m8 0h8m8 0h8m8 0h8m8 0h4" />
                </svg>
            ) : id === 'truongchat' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <path d="M34 30h108v66H78l-22 20V96H34V30Z" />
                    <path d="M158 58h48v60h-18v18l-20-18h-54V96M58 52h60m-60 20h38" />
                </svg>
            ) : id === 'truongfiles' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <path d="M32 40V28h52l12 12h112v94H32V40Zm0 0h64M120 54v80M32 54h176" />
                    <path d="M46 72h50m-50 18h36m-36 18h44m46-36h50m-50 18h36m-36 18h44" />
                </svg>
            ) : id === 'truonglauncher' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <rect x="50" y="26" width="46" height="46" rx="8" /><rect x="144" y="26" width="46" height="46" rx="8" />
                    <rect x="50" y="88" width="46" height="46" rx="8" /><rect x="144" y="88" width="46" height="46" rx="8" />
                    <path d="M167 98v22m-9-9 9 9 9-9M61 49h24m-24 62h24m70-62h24" />
                </svg>
            ) : id === 'truongradar' ? (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <circle cx="120" cy="80" r="56" /><circle cx="120" cy="80" r="32" /><circle cx="120" cy="80" r="4" />
                    <path d="M120 14v12m0 108v12M54 80h12m108 0h12M50 46a78 78 0 0 0 0 68M36 38a96 96 0 0 0 0 84" />
                </svg>
            ) : (
                <svg viewBox="0 0 240 160" fill="none" stroke="currentColor">
                    <path d="M34 53h42l12-19h64l12 19h42v79H34V53Z" />
                    <circle cx="120" cy="91" r="32" /><circle cx="120" cy="91" r="22" />
                    <path d="M48 66h20m110 0h14M93 24h54" />
                </svg>
            )}
        </div>
    )
}

export function AppComingSoon({ moduleId }) {
    const module = APP_MODULES.find(candidate => candidate.id === moduleId)
    return (
        <div className="explore-page apps-page animate-fade-in pt-[74px]">
            <section className="app-coming-soon max-w-7xl mx-auto px-6 py-20 md:py-28" aria-labelledby="app-title">
                <Link to="/apps" state={{ restoreScroll: '/apps' }} className="explore-back">← All apps</Link>
                <div className="app-coming-soon-content">
                    <AppArt id={module.id} />
                    <span className="app-status">Coming soon</span>
                    <h1 id="app-title" className="font-serif text-4xl md:text-6xl text-charcoal">{module.title}</h1>
                    <p>{module.detail}</p>
                    <Link to="/editor" className="app-editor-link">Try Web Editor →</Link>
                </div>
            </section>
        </div>
    )
}

export default function Apps() {
    return (
        <div className="explore-page apps-page animate-fade-in pt-[74px]">
            <header className="explore-header max-w-7xl mx-auto px-6 pt-14 pb-8 md:pt-20 md:pb-12">
                <div className="linen-section-heading editorial-motion-frame">
                    <span>Software</span>
                    <h1 className="font-serif text-4xl md:text-6xl font-normal text-charcoal">Apps</h1>
                    <p>Photography, media, and desktop tools.</p>
                </div>
            </header>
            <div className="app-categories max-w-7xl mx-auto px-6 pb-20 md:pb-28">
                {APP_CATEGORIES.map((category, index) => (
                    <section key={category.id} className="catalog-section" aria-labelledby={`apps-${category.id}`}>
                        <div className="flex items-center gap-4 mb-8">
                            <span className="linen-category-number shrink-0">{String(index + 1).padStart(2, '0')}</span>
                            <h2 id={`apps-${category.id}`} className="font-serif text-2xl font-normal text-charcoal">{category.title}</h2>
                        </div>
                        <div className="explore-modules app-modules">
                            {category.modules.map(module => (
                                <Link
                                    key={module.id}
                                    data-route-card="app"
                                    to={module.path}
                                    className="explore-module-card linen-media-frame linen-photo-frame editorial-motion-media"
                                    onClick={() => saveVerticalScroll('/apps')}
                                    onPointerMove={handlePointerTilt}
                                    onPointerLeave={handlePointerTilt}
                                >
                                    <span className="linen-photo-glow" />
                                    <AppArt id={module.id} />
                                    <div>
                                        <span className="app-status">{module.comingSoon ? 'Coming soon' : module.platform}</span>
                                        <h3>{module.title}</h3>
                                        <p>{module.detail}</p>
                                    </div>
                                    <span className="explore-module-arrow" aria-hidden="true">→</span>
                                </Link>
                            ))}
                        </div>
                    </section>
                ))}
            </div>
        </div>
    )
}
