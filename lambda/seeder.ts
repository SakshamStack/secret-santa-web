import { randomUUID } from 'crypto';
import type { ExclusionRule, ParticipantProfile } from '@shared/types';

export function buildDemoSeedData(budgetAmount: number): {
  participants: ParticipantProfile[];
  exclusions: ExclusionRule[];
} {
  const cap = (ratio: number) => Math.max(5, Math.round(budgetAmount * ratio));

  const participants: ParticipantProfile[] = [
    {
      userSub: 'demo-maya-seattle',
      displayName: 'Maya Lin',
      email: 'maya.demo@secretsantasorted.local',
      city: 'Seattle, WA',
      shippingAddress: '412 Pine St, Apt 8B, Seattle, WA 98101',
      status: 'ACTIVE',
      isOrganizer: false,
      wishlistCount: 2,
      hasAddress: true,
      isDemoSeed: true,
      allergiesNotes: 'No tree nuts please; loves pour-over coffee and sci-fi paperbacks.',
      wishlist: [
        {
          id: randomUUID(),
          title: 'Fellow Ceramic Coffee Mug (12oz)',
          url: 'https://example.com/fellow-mug',
          estimatedPrice: cap(0.65),
          notes: 'Matte stone white or sage green',
        },
        {
          id: randomUUID(),
          title: 'Single-Origin Ethiopian Coffee Beans',
          estimatedPrice: cap(0.45),
          notes: 'Whole bean, light roast',
        },
      ],
    },
    {
      userSub: 'demo-liam-seattle',
      displayName: 'Liam Chen',
      email: 'liam.demo@secretsantasorted.local',
      city: 'Seattle, WA',
      shippingAddress: '412 Pine St, Apt 8B, Seattle, WA 98101',
      status: 'ACTIVE',
      isOrganizer: false,
      wishlistCount: 2,
      hasAddress: true,
      isDemoSeed: true,
      allergiesNotes: 'Allergic to wool; prefers cotton or fleece.',
      wishlist: [
        {
          id: randomUUID(),
          title: 'Mechanical Keyboard Desk Mat',
          url: 'https://example.com/desk-mat',
          estimatedPrice: cap(0.6),
          notes: 'Topographic dark slate pattern',
        },
        {
          id: randomUUID(),
          title: 'Stainless Cocktail Jigger & Spoon',
          estimatedPrice: cap(0.5),
        },
      ],
    },
    {
      userSub: 'demo-priya-austin',
      displayName: 'Priya Nair',
      email: 'priya.demo@secretsantasorted.local',
      city: 'Austin, TX',
      shippingAddress: '1908 South Congress Ave, #204, Austin, TX 78704',
      status: 'ACTIVE',
      isOrganizer: false,
      wishlistCount: 2,
      hasAddress: true,
      isDemoSeed: true,
      allergiesNotes: 'Vegetarian; loves spicy snacks and indoor plants.',
      wishlist: [
        {
          id: randomUUID(),
          title: 'Self-Watering Terracotta Herb Planter',
          estimatedPrice: cap(0.7),
        },
        {
          id: randomUUID(),
          title: 'Artisanal Chili Crisp Trio',
          estimatedPrice: cap(0.55),
        },
      ],
    },
    {
      userSub: 'demo-mateo-chicago',
      displayName: 'Mateo Alvarez',
      email: 'mateo.demo@secretsantasorted.local',
      city: 'Chicago, IL',
      shippingAddress: '2450 N Lincoln Ave, Unit 3F, Chicago, IL 60614',
      status: 'ACTIVE',
      isOrganizer: false,
      wishlistCount: 2,
      hasAddress: true,
      isDemoSeed: true,
      allergiesNotes: 'Cold-weather runner; size M gloves.',
      wishlist: [
        {
          id: randomUUID(),
          title: 'Merino Running Beanie',
          estimatedPrice: cap(0.75),
          notes: 'Charcoal or forest green',
        },
        {
          id: randomUUID(),
          title: 'Insulated Travel Tumbler',
          estimatedPrice: cap(0.6),
        },
      ],
    },
    {
      userSub: 'demo-chloe-nyc',
      displayName: 'Chloe Moreau',
      email: 'chloe.demo@secretsantasorted.local',
      city: 'New York, NY',
      shippingAddress: '318 Bergen St, Fl 2, Brooklyn, NY 11217',
      status: 'ACTIVE',
      isOrganizer: false,
      wishlistCount: 2,
      hasAddress: true,
      isDemoSeed: true,
      allergiesNotes: 'No synthetic floral candles; loves cedarwood or citrus scents.',
      wishlist: [
        {
          id: randomUUID(),
          title: 'Cedar & Bergamot Soy Candle',
          estimatedPrice: cap(0.65),
        },
        {
          id: randomUUID(),
          title: 'Japanese Fountain Pen (Fine Nib)',
          estimatedPrice: cap(0.7),
        },
      ],
    },
    {
      userSub: 'demo-noah-toronto',
      displayName: 'Noah Tremblay',
      email: 'noah.demo@secretsantasorted.local',
      city: 'Toronto, ON',
      shippingAddress: '88 Ossington Ave, Suite 5, Toronto, ON M6J 2Z2',
      status: 'ACTIVE',
      isOrganizer: false,
      wishlistCount: 2,
      hasAddress: true,
      isDemoSeed: true,
      allergiesNotes: 'Loves board games and dark chocolate (70%+).',
      wishlist: [
        {
          id: randomUUID(),
          title: 'Scout Card Game',
          estimatedPrice: cap(0.55),
        },
        {
          id: randomUUID(),
          title: 'Single-Origin Dark Chocolate Bar Set',
          estimatedPrice: cap(0.45),
        },
      ],
    },
    {
      userSub: 'demo-elena-denver',
      displayName: 'Elena Vance',
      email: 'elena.demo@secretsantasorted.local',
      city: 'Denver, CO',
      shippingAddress: '1422 Pearl St, Apt 401, Denver, CO 80203',
      status: 'ACTIVE',
      isOrganizer: false,
      wishlistCount: 2,
      hasAddress: true,
      isDemoSeed: true,
      allergiesNotes: 'Gluten-free; loves watercolor sketching.',
      wishlist: [
        {
          id: randomUUID(),
          title: 'Pocket Watercolor Travel Kit',
          estimatedPrice: cap(0.8),
        },
        {
          id: randomUUID(),
          title: 'Cold-Press Cotton Sketchbook (A5)',
          estimatedPrice: cap(0.45),
        },
      ],
    },
  ];

  const coupleGroup = randomUUID();
  const exclusions: ExclusionRule[] = [
    // Maya & Liam live together in Seattle -> symmetric exclusion
    {
      ruleId: randomUUID(),
      giverSub: 'demo-maya-seattle',
      receiverSub: 'demo-liam-seattle',
      ruleType: 'SYMMETRIC',
      pairGroupId: coupleGroup,
    },
    {
      ruleId: randomUUID(),
      giverSub: 'demo-liam-seattle',
      receiverSub: 'demo-maya-seattle',
      ruleType: 'SYMMETRIC',
      pairGroupId: coupleGroup,
    },
    // Priya drew Mateo last year -> directed exclusion
    {
      ruleId: randomUUID(),
      giverSub: 'demo-priya-austin',
      receiverSub: 'demo-mateo-chicago',
      ruleType: 'DIRECTED',
    },
    // Chloe drew Noah last year -> directed exclusion
    {
      ruleId: randomUUID(),
      giverSub: 'demo-chloe-nyc',
      receiverSub: 'demo-noah-toronto',
      ruleType: 'DIRECTED',
    },
  ];

  return { participants, exclusions };
}
