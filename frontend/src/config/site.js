// Business details shown on the legal and contact pages and in Razorpay Checkout.
// Razorpay reviews these pages when activating live payments; keep them in
// line with the details on your Razorpay account. Leave contactPhone empty to hide it.
export const SITE = {
  productName: 'TaskFlow',
  businessName: 'Amrutha Varshini P',
  ownerName: 'Amrutha Varshini', // shown in the site footer
  contactEmail: 'amruthavpt@gmail.com',
  contactPhone: '',
  address: 'No. 7, Meigai Vinayagar Street, Kumaran Colony, Vadapalani, Chennai, Tamil Nadu 600026, India',
  jurisdiction: 'Chennai, India',
  policiesUpdated: '19 December 2026',
};

// Shown on the public home and pricing pages. Keep in line with
// backend/src/modules/billing/plans.js.
export const PUBLIC_PLANS = [
  {
    id: 'free', name: 'Free', price: '₹0', period: 'forever',
    blurb: 'For small teams getting started.',
    features: ['Up to 5 members', 'Up to 100 tasks', '50 MB of file storage', 'Projects, boards, list view and My work', 'Comments, @mentions, checklists and live updates', 'Private projects for chosen members'],
  },
  {
    id: 'pro', name: 'Pro', price: '₹799', period: 'per workspace / month',
    blurb: 'For teams that need room to grow.',
    features: ['Unlimited members', 'Unlimited tasks', '500 MB of file storage', 'Everything in Free'],
  },
];
