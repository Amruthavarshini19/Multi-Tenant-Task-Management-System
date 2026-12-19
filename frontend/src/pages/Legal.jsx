import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import ThemeToggle from '../components/ThemeToggle';
import { SITE } from '../config/site';

const Shell = ({ title, children, dated = true }) => (
  <div className="min-h-screen bg-background">
    <header className="site-header">
      <div className="h-16 px-6 flex items-center justify-between max-w-4xl mx-auto">
        <Link to="/" className="flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="w-4 h-4" /> {SITE.productName}
        </Link>
        <ThemeToggle />
      </div>
    </header>
    <main className="max-w-3xl mx-auto px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {dated && <p className="text-sm text-muted-foreground mt-2">Last updated: {SITE.policiesUpdated}</p>}
      <div className="mt-8 space-y-6 text-[15px] leading-relaxed [&_h2]:text-xl [&_h2]:font-bold [&_h2]:mt-10 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:space-y-1">
        {children}
      </div>
    </main>
    <footer className="site-footer mt-16">
      <div className="max-w-3xl mx-auto px-6 py-8 flex flex-wrap items-center justify-between gap-4">
        <LegalFooter />
        <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} {SITE.productName} · Owned by <span className="font-semibold text-foreground">{SITE.ownerName}</span></p>
      </div>
    </footer>
  </div>
);

export const LegalFooter = ({ className = '' }) => (
  <nav aria-label="Legal" className={`flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground ${className}`}>
    <Link to="/about" className="hover:underline">About</Link>
    <Link to="/pricing" className="hover:underline">Pricing</Link>
    <Link to="/terms" className="hover:underline">Terms</Link>
    <Link to="/privacy" className="hover:underline">Privacy</Link>
    <Link to="/refunds" className="hover:underline">Cancellation & Refunds</Link>
    <Link to="/shipping" className="hover:underline">Shipping & Delivery</Link>
    <Link to="/contact" className="hover:underline">Contact</Link>
  </nav>
);

export const Terms = () => (
  <Shell title="Terms of Service">
    <p>These terms apply to your use of {SITE.productName} (the "Service"), provided by {SITE.businessName} ("we", "us"). By creating an account or using the Service you agree to them.</p>
    <h2>1. Accounts</h2>
    <ul>
      <li>You must give a real email address that you control and keep your password secret.</li>
      <li>You are responsible for activity in your account and in workspaces you administer.</li>
      <li>Workspace admins decide who joins their workspace and what members can do.</li>
    </ul>
    <h2>2. Acceptable use</h2>
    <p>Don't use the Service to break the law, send spam, upload malicious code, try to access other workspaces' data, or disrupt the Service. We may suspend accounts that do.</p>
    <h2>3. Your content</h2>
    <p>You own the tasks, comments and other content you put into the Service. You give us permission to store and process it only to run the Service for you.</p>
    <h2>4. Plans and payment</h2>
    <ul>
      <li>The Free plan is free with the limits shown on the Plan & Billing page.</li>
      <li>The Pro plan is a monthly subscription per workspace, charged in advance through Razorpay until cancelled.</li>
      <li>Cancellation and refunds are covered by our <Link to="/refunds" className="underline">Cancellation & Refund Policy</Link>.</li>
      <li>We may change prices with at least 30 days' notice by email before your next renewal.</li>
    </ul>
    <h2>5. Availability</h2>
    <p>We work to keep the Service available and your data backed up, but it is provided "as is" without guarantees of uninterrupted operation.</p>
    <h2>6. Liability</h2>
    <p>To the extent permitted by law, our total liability for any claim relating to the Service is limited to the amount you paid us in the 3 months before the claim.</p>
    <h2>7. Ending your use</h2>
    <p>You can leave or delete a workspace at any time from Settings. Deleting a workspace permanently removes its data.</p>
    <h2>8. Governing law</h2>
    <p>These terms are governed by the laws of India. Courts in {SITE.jurisdiction} have jurisdiction.</p>
    <h2>9. Contact</h2>
    <p>Questions: {SITE.contactEmail}</p>
  </Shell>
);

export const Privacy = () => (
  <Shell title="Privacy Policy">
    <p>This policy explains what {SITE.businessName} collects when you use {SITE.productName} and how it is used.</p>
    <h2>What we collect</h2>
    <ul>
      <li><strong>Account data:</strong> email address, a securely hashed password (never the password itself), and, if you use Google sign-in, your Google account ID and verified email.</li>
      <li><strong>Workspace content:</strong> projects, tasks, comments, checklists, files you attach, labels and the activity history of your workspace.</li>
      <li><strong>Technical data:</strong> IP address and browser type for signed-in devices, used for security and abuse prevention.</li>
      <li><strong>Billing data:</strong> payments are handled by Razorpay. We store your subscription status, not your card or bank details.</li>
    </ul>
    <h2>How we use it</h2>
    <ul>
      <li>To run the Service: sign-in, workspaces, notifications you've enabled.</li>
      <li>To send account emails (verification, invitations, password resets, task notifications). You can turn off task emails in Settings.</li>
      <li>To keep the Service secure and fix problems.</li>
    </ul>
    <p>We don't sell your data or use it for advertising.</p>
    <h2>Who we share it with</h2>
    <ul>
      <li>Razorpay (payments), Brevo (email delivery), and our hosting providers Vercel, Render and Neon, only as needed to run the Service.</li>
      <li>Authorities, if the law requires it.</li>
    </ul>
    <h2>Retention and deletion</h2>
    <p>Workspace data is kept until the workspace is deleted. Our database provider keeps short-term recovery copies, which expire automatically. To delete your account, contact {SITE.contactEmail}.</p>
    <h2>Your rights</h2>
    <p>You can ask to see, correct or delete your personal data, subject to applicable law including India's Digital Personal Data Protection Act, 2023. Contact {SITE.contactEmail}.</p>
    <h2>Cookies</h2>
    <p>We use one essential cookie to keep you signed in. We don't use advertising or tracking cookies.</p>
  </Shell>
);

export const Refunds = () => (
  <Shell title="Cancellation & Refund Policy">
    <h2>Cancelling</h2>
    <ul>
      <li>Workspace admins can cancel Pro at any time from <strong>Plan & Billing</strong>.</li>
      <li>After cancelling you keep Pro until the end of the period you've already paid for. You won't be charged again.</li>
      <li>At the end of that period the workspace moves to the Free plan. Nothing is deleted; if you're over the Free limits you just can't add more members or tasks.</li>
    </ul>
    <h2>Refunds</h2>
    <ul>
      <li>Monthly payments for a period that has already started are not refunded, including partly used months.</li>
      <li>If you were charged by mistake (for example a duplicate charge, or a charge after you cancelled), contact {SITE.contactEmail} within 7 days with the payment ID from your Razorpay receipt. Approved refunds are returned to the original payment method within 5–7 working days.</li>
      <li>If a payment fails, Razorpay retries it. If it keeps failing, the subscription stops and the workspace moves to Free; you aren't charged for that period.</li>
    </ul>
  </Shell>
);

export const Contact = () => (
  <Shell title="Contact Us">
    <p>We're happy to help with questions about your account, billing or the Service.</p>
    <ul>
      <li><strong>Email:</strong> {SITE.contactEmail}</li>
      {SITE.contactPhone && <li><strong>Phone:</strong> {SITE.contactPhone}</li>}
      <li><strong>Business:</strong> {SITE.businessName}</li>
      <li><strong>Address:</strong> {SITE.address}</li>
    </ul>
    <p>We aim to reply within 2 working days.</p>
    <h2>Grievance officer</h2>
    <p>For complaints about the Service or how your personal data is handled, write to our grievance officer, {SITE.businessName}, at {SITE.contactEmail}. We acknowledge complaints within 48 hours and aim to resolve them within 15 days.</p>
  </Shell>
);

export const Shipping = () => (
  <Shell title="Shipping & Delivery Policy">
    <p>{SITE.productName} is an online software service. There are no physical goods, so nothing is shipped.</p>
    <h2>How the Service is delivered</h2>
    <ul>
      <li>When you create an account, your workspace is available immediately in your browser at this website.</li>
      <li>When you upgrade to Pro, Pro features are switched on for your workspace as soon as Razorpay confirms the payment, usually within a few seconds. You'll see the change on the <strong>Plan &amp; Billing</strong> page.</li>
      <li>Renewals are charged monthly and your access continues without interruption.</li>
    </ul>
    <h2>If access doesn't start</h2>
    <p>If you've paid and your workspace still shows the Free plan after 30 minutes, contact {SITE.contactEmail} with the payment ID from your Razorpay receipt and we'll fix it or refund you, as described in our <Link to="/refunds" className="underline">Cancellation &amp; Refund Policy</Link>.</p>
  </Shell>
);

export const About = () => (
  <Shell title={`About ${SITE.productName}`} dated={false}>
    <p>{SITE.productName} is a task and project management tool for small teams and startups. It brings projects, boards, tasks, comments and files into one place, and updates live as your team works, so everyone knows what's happening without chasing updates.</p>
    <h2>What you can do with it</h2>
    <ul>
      <li>Organise work into projects with their own board columns, or view everything as a list.</li>
      <li>Assign tasks, set priorities and due dates, and track your own work across projects in <strong>My work</strong>.</li>
      <li>Discuss tasks in comments, @mention teammates, attach files and break work down into checklists.</li>
      <li>Invite your team with roles, keep sensitive projects private, and review an audit log of changes.</li>
    </ul>
    <h2>Pricing</h2>
    <p>{SITE.productName} is free for teams of up to 5 people. The Pro plan costs ₹799 per workspace per month. See <Link to="/pricing" className="underline">Pricing</Link> for details.</p>

    <section aria-labelledby="owner" className="glow-card rounded-2xl p-6 !mt-12 not-prose">
      <p className="text-xs font-semibold uppercase tracking-wider text-primary">Owner details</p>
      <h2 id="owner" className="!mt-2">Who runs {SITE.productName}</h2>
      <dl className="mt-4 grid sm:grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Owner</dt>
        <dd className="font-medium">{SITE.businessName}</dd>
        <dt className="text-muted-foreground">Based in</dt>
        <dd className="font-medium">{SITE.jurisdiction}</dd>
        <dt className="text-muted-foreground">Email</dt>
        <dd className="font-medium"><a href={`mailto:${SITE.contactEmail}`} className="underline">{SITE.contactEmail}</a></dd>
      </dl>
      <p className="mt-4 text-sm text-muted-foreground">Our full address is on the <Link to="/contact" className="underline">Contact</Link> page.</p>
    </section>
  </Shell>
);
