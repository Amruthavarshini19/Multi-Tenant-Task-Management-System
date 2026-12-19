import React from 'react';
import { PublicHeader, PublicFooter, PricingCards, PricingNotes } from './Home';

const Pricing = () => (
  <div className="min-h-screen bg-background">
    <PublicHeader />
    <main className="px-6 pt-16">
      <h1 className="text-4xl font-bold tracking-tight text-center">Pricing</h1>
      <p className="text-center text-muted-foreground mt-3 mb-12">Start free. Upgrade a workspace to Pro when your team grows.</p>
      <PricingCards />
      <PricingNotes />
    </main>
    <PublicFooter />
  </div>
);

export default Pricing;
