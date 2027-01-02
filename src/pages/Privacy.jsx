import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import LegalPage, { SupportEmail } from '../components/LegalPage'
import { clearEditorSession } from '../editor/sessionStore'
import { analyticsPreference, setAnalyticsPreference, subscribeToAnalyticsPreference } from '../utils/analytics'

export default function Privacy() {
    const [analytics, setAnalytics] = useState(analyticsPreference)
    const [clearing, setClearing] = useState(false)
    const [storageNotice, setStorageNotice] = useState('')
    useEffect(() => subscribeToAnalyticsPreference(() => setAnalytics(analyticsPreference())), [])

    const chooseAnalytics = enabled => {
        setAnalyticsPreference(enabled)
        setAnalytics(analyticsPreference())
    }
    const clearSavedPhoto = async () => {
        setClearing(true)
        try {
            await clearEditorSession()
            setStorageNotice('The saved editor session was cleared from this browser. Your original files are unchanged.')
        } catch {
            setStorageNotice('The saved session could not be cleared here. Close other editor tabs and use your browser’s site-data settings.')
        } finally { setClearing(false) }
    }

    return (
        <LegalPage title="Privacy Notice" updated="January 2, 2027">
            <section>
                <h2>Who operates this site</h2>
                <p>Ian Truong Photography is operated by Ian Truong, an individual photographer based in Oregon, United States. This notice covers this website, client galleries, inquiries, and the site’s print-order integration. The web editor and Photo API are part of this website. The apps you can download here are separate programs hosted on GitHub, and this notice does not cover them. Contact <SupportEmail subject="Privacy request" /> for privacy questions or requests.</p>
            </section>
            <section>
                <h2>Information this site uses</h2>
                <ul>
                    <li><strong>Inquiries:</strong> your name, email address, message, and subsequent correspondence, used to respond and discuss photography services. Messages are delivered by email; submitting an inquiry does not subscribe you to marketing.</li>
                    <li><strong>Client access:</strong> email addresses, account identifiers, authentication records, and assigned galleries, used to sign you in, deliver media, and protect access. AWS Cognito handles authentication.</li>
                    <li><strong>Photographs and videos:</strong> images, voices where recorded, album information, descriptions, and associated camera or capture metadata, used for display, delivery, editing comparisons, backup, and requested prints. Downloads are the original uploaded files. They can hold details the gallery does not show, such as the camera’s serial number and, if it was recorded, where the photo was taken.</li>
                    <li><strong>Operation and security:</strong> request and device/network information, including IP addresses in infrastructure logs and protected IP-derived rate-limit identifiers, used to deliver content, prevent abuse, and investigate errors.</li>
                </ul>
                <p>Public albums are visible to other visitors. People with a shared-album link or code can access the content it unlocks; keep it private if you do not want it forwarded. Downloaded or reposted copies are outside the site’s control.</p>
            </section>
            <section>
                <h2>Aggregate website analytics</h2>
                <p>This site uses first-party, cookie-free analytics to count public page loads, album views, downloads, contact-form completions, homepage exploration clicks, approximate traffic-source categories, device class, country, Core Web Vitals, and frontend error categories. Analytics records do not store cookies, visitor or session identifiers, raw IP addresses, precise location, complete referrer URLs, user-agent strings, form contents, or private-gallery activity. Country is reduced to a country code at the website edge. Daily counters are scheduled to expire after 400 days; provider cleanup can take additional time. Security and delivery logs are separate from these counters.</p>
                <p>Aggregate analytics are enabled by default unless you opt out or your browser sends Global Privacy Control (GPC) or Do Not Track (DNT). Either signal disables these analytics, even if you previously allowed them. This choice applies to this browser and this site’s analytics; necessary security processing and third-party checkout have separate controls.</p>
                <div className="legal-controls">
                    <p role="status">Current setting: <strong>{analytics.enabled ? 'Aggregate analytics allowed' : 'Aggregate analytics disabled'}</strong>{analytics.source === 'privacy-signal' ? ' (your browser privacy signal is being honored)' : ''}.</p>
                    <div className="legal-controls-actions">
                        <button type="button" onClick={() => chooseAnalytics(true)}>Allow aggregate analytics</button>
                        <button type="button" onClick={() => chooseAnalytics(false)}>Opt out</button>
                    </div>
                </div>
            </section>
            <section>
                <h2>Browser storage and the photo editor</h2>
                <p>The browser stores your sign-in, appearance, analytics, TV mode, editor, and 3D gallery choices, and remembers your place while you browse. Opening a private or shared album also sets short-lived cookies that let your browser load that album’s photos and videos. They last about ten minutes, renew while you view the album, and are not used for analytics or advertising. The photo editor processes selected files on your device and saves an image and editing settings in this browser for session recovery. Selecting a file in the editor does not upload it to the gallery or send it to the photographer. Local recovery data remains until it is replaced, cleared in the editor, cleared below, or removed through browser site-data controls. Clearing browser data can also sign you out and reset preferences.</p>
                <div className="legal-controls">
                    <p>Close other editor tabs before clearing recovery data so they cannot save the session again.</p>
                    <div className="legal-controls-actions"><button type="button" disabled={clearing} onClick={clearSavedPhoto}>{clearing ? 'Clearing…' : 'Clear saved editor session'}</button></div>
                    <p role="status">{storageNotice}</p>
                </div>
            </section>
            <section>
                <h2>Shared 3D gallery</h2>
                <p>The 3D gallery can be visited together with other people or alone. “Visit together” is selected unless you choose “Explore alone”, and this browser remembers the choice. When visiting together, your browser connects to a room server, and other visitors in the same part of the gallery see the avatar you picked, where you are and which way you face, how you move, your emotes and wheelchair use, and which room or album you are in. The shared room has no chat, names, account details, or photos of you.</p>
                <p>To stop one network from overloading the shared rooms, the room server counts connections and usage per network for the current day. It does not save your IP address in its own records. Cloudflare, which runs it, keeps technical logs of a sample of connections for up to seven days, and those logs can include your IP address. The room server itself keeps a short code made from your address and a random key that is replaced, and the old one deleted, every day at midnight UTC. Each code is shared by thousands of possible addresses, so it cannot be turned back into your address. The counts are deleted with the key. Your avatar and position are kept only while you are connected. A join link you share contains only a room number and a random code, which lets its holder find you in the gallery while you are connected. Exploring alone does not connect to the room server.</p>
            </section>
            <section>
                <h2>Service providers and sharing</h2>
                <ul>
                    <li><a href="https://aws.amazon.com/privacy/">Amazon Web Services</a> provides hosting, authentication, application storage, media delivery, and operational/security services.</li>
                    <li><a href="https://policies.google.com/privacy">Google</a> provides Drive storage for selected media backups and archives, and Gmail for correspondence. In Chrome and similar browsers, opening TV mode also loads Google’s Cast software, which lets you send the slideshow to a TV. Google then receives connection information, such as your IP address.</li>
                    <li><a href="https://www.oracle.com/legal/privacy/">Oracle Cloud</a> hosts a view-only onion edition of this site for Tor Browser. It holds copies of public albums only and keeps no visit logs. It has its own short privacy page.</li>
                    <li><a href="https://resend.com/legal/privacy-policy">Resend</a> delivers contact-form messages and account/gallery emails.</li>
                    <li><a href="https://www.cloudflare.com/privacypolicy/">Cloudflare Workers</a> runs the room server for visiting the 3D gallery together and processes connection information, including IP addresses, to do so.</li>
                    <li><a href="https://www.cloudflare.com/turnstile-privacy-policy/">Cloudflare Turnstile</a> processes network and browser signals to protect forms and improve bot detection. It is loaded on protected forms, including login and contact.</li>
                    <li><a href="https://www.pictorem.com/privacy.html">Pictorem Inc.</a> handles optional print orders on its own website. Pictorem and its payment providers handle checkout and payment processing. This site does not collect your payment-card details.</li>
                </ul>
                <p>I do not sell personal information or use the site’s first-party analytics for advertising across other websites. Information is disclosed to providers as needed for the activities described here, and when reasonably necessary to comply with law or protect rights and security. Public photographs are also disclosed to the audiences for which they are published.</p>
                <p>Providers may process information in the United States and other countries where they operate. Third-party services may collect device, network, and browsing information over time or across websites under their own policies. Pictorem’s privacy policy describes cookies and third-party analytics and advertising on its website. The site’s analytics opt-out does not control those services. Links to Instagram and GitHub take you to services with their own privacy practices.</p>
            </section>
            <section>
                <h2>Optional print ordering</h2>
                <p>Choosing “Order a Print” opens Pictorem in a new tab and sends it the selected edited photo’s full-resolution file address and this site’s Pictorem account ID. Pictorem can fetch the photo and any embedded metadata before you place an order. For a private or share-code gallery, this site first verifies your access and then issues a five-minute link for that one photo. Anyone with the temporary link can use it until it expires. Your sign-in credentials, gallery share code, and other gallery photos stay on this site.</p>
                <p>Pictorem handles product selections, contact and delivery details, billing and order information, and device and network information under its <a href="https://www.pictorem.com/privacy.html">privacy policy</a>. Orders may be associated with this site’s Pictorem account. Removing a photo here does not remove a copy or order record already held by Pictorem. See <Link to="/print-policy">Print Orders &amp; Returns</Link> for ordering and support.</p>
            </section>
            <section>
                <h2>Retention, backups, and deletion</h2>
                <p>Contact correspondence is retained as needed to answer inquiries, provide requested services, and resolve related issues. Account and gallery records are retained while providing access and for necessary administration. Media backups and archives support recovery, later delivery, and editing comparisons. Security records follow configured retention and investigation needs. Order, payment, and dispute records may need to be kept for tax, accounting, fraud prevention, or legal obligations.</p>
                <p>An album I delete from the website is hidden right away and can stay in a recovery area for up to 30 days before it is erased. Copies on the onion edition are removed after an album stops being public. Removing a gallery or account from the website does not automatically erase Google Drive backups, separate original archives, email correspondence, or print-provider records. A request to delete personal information is reviewed across those systems separately. Where information must be retained, I will explain the reason when responding. Backup expiry and provider deletion may take additional time. If a backup is restored, applicable deletion requests will be honored before restored information is returned to active use.</p>
            </section>
            <section>
                <h2>Your choices and requests</h2>
                <p>Email <SupportEmail subject="Privacy request" /> or use the <Link to="/contact">contact form</Link> to request access to, a copy of, correction of, or deletion of information associated with you. You can also request removal of your account, a private gallery, or a photograph in which you appear. Include enough context to locate the records, such as an album link or the email used for your account. Do not send passwords, payment-card details, or identity documents with an initial request.</p>
                <p>I may ask for proportionate information to verify your identity or an agent’s authority before disclosing or deleting records. Available legal rights and exceptions depend on your location and the laws that apply. Where applicable, these may include portability, details about recipients, opting out of sale, targeted advertising or certain profiling, and appealing a denied request. This site does not use your information to make automated decisions about eligibility for employment, credit, or similar opportunities.</p>
                <p>If a request is declined, reply to the decision or email with the subject “Privacy appeal.” Requests and appeals are handled within applicable legal deadlines, with any extension explained. You will not be treated unfairly for exercising applicable privacy rights. You may also contact your state privacy regulator, including the <a href="https://www.doj.state.or.us/consumer-protection/">Oregon Department of Justice</a>.</p>
            </section>
            <section>
                <h2>Children</h2>
                <p>The website is intended for a general audience, not for children under 13 to submit information or create accounts. A parent or guardian can contact me about a child’s information or photograph. If you believe a child under 13 submitted personal information through the site, please contact me so I can investigate and address it.</p>
            </section>
            <section>
                <h2>Changes to this notice</h2>
                <p>Updates are published on this page with a new revision date. Material changes will be called out here and, where required, brought to affected users’ attention through an additional website notice or direct message before the new practice takes effect. Any legally required consent will be requested separately; reading this notice is not consent.</p>
                <p><strong>January 2, 2027.</strong> Added the onion edition and Oracle Cloud, Google’s Cast software in TV mode, the cookies for private and shared albums, connection logs for the 3D gallery, details that downloads can hold, the recovery period for deleted albums, and which apps this notice covers.</p>
                <p>December 3, 2026: added the shared 3D gallery section and Cloudflare Workers as the provider that runs its room server.</p>
                <p>November 18, 2026: updated the print section to explain how selected photos are sent to Pictorem and how it handles orders.</p>
                <p>September 17, 2026: added the Oregon operator and direct contact, explained Drive backups and editor storage, clarified privacy signals and print-provider processing, and expanded the request and retention information.</p>
            </section>
        </LegalPage>
    )
}
