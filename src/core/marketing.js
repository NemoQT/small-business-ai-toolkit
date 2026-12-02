// Marketing drafts: a content calendar, social post drafts, seasonal promotion ideas,
// service descriptions and a list of marketing ideas suited to the business type.
//
// Everything is template-driven and seeded, so the same inputs always give the same
// drafts. Facts (services, prices, hours, highlights) come only from the profile. Every
// output is a draft for the owner to edit; nothing here posts anywhere.

import {
  WEEKDAY_KEYS, WEEKDAY_NAMES, addDays, createRng, formatDate, formatDayHuman, formatMoney, nextMonday,
  nthWeekdayOfMonth, requireLocal, shuffled, startOfDay, MONTH_NAMES,
} from './util.js';

export const DRAFT_LABEL = 'DRAFT — edit before posting';

export const CHANNELS = Object.freeze({
  instagram: 'Instagram',
  facebook: 'Facebook',
  'google-business-profile': 'Google Business Profile',
  email: 'Email newsletter',
});

export const PILLARS = Object.freeze({
  'service-spotlight': 'Service spotlight',
  tip: 'Helpful tip',
  'behind-the-scenes': 'Behind the scenes',
  'meet-the-team': 'Meet the team',
  faq: 'Common question',
  highlight: 'What makes us different',
  seasonal: 'Seasonal moment',
});

const STAFF_NOUN = {
  'hair-salon': 'stylist', barbershop: 'barber', 'nail-salon': 'nail technician',
  'home-services': 'technician', restaurant: 'team', retail: 'counter team',
};

const HASHTAGS = {
  'hair-salon': ['HairSalon', 'HairColor'],
  barbershop: ['Barbershop', 'FreshCut'],
  'nail-salon': ['NailSalon', 'NailArt'],
  'home-services': ['HVAC', 'HomeComfort'],
  restaurant: ['Tacos', 'LocalEats'],
  retail: ['HardwareStore', 'ShopLocal'],
};

// General-knowledge tips. They avoid claims about the business itself.
const TIPS = {
  'hair-salon': [
    'Washing with lukewarm rather than hot water helps color last longer between appointments.',
    'A heat protectant before blow-drying or straightening helps reduce breakage.',
    'Most people book a trim every 6 to 10 weeks to keep ends healthy.',
    'Bring a photo of a look you like to your consultation; it makes the conversation easier.',
  ],
  barbershop: [
    'Most fades stay sharp for 2 to 3 weeks; booking your next cut before you leave saves a wait.',
    'A few drops of beard oil after a shower keeps the skin underneath from getting dry.',
    'Bring a photo of a cut you like; it is the quickest way to agree on a style.',
    'Rinse with cool water after a shave to calm the skin.',
  ],
  'nail-salon': [
    'Cuticle oil once a day helps gel and polish last longer.',
    'Wear gloves for dishes and cleaning to protect your manicure.',
    'Let us remove gel for you; peeling it off can take layers of the nail with it.',
    'Tell your technician about any past reactions to products before your service.',
  ],
  'home-services': [
    'Most 1-inch furnace filters need changing every 1 to 3 months.',
    'Keep 2 feet of clear space around your furnace and outdoor unit.',
    'Test your carbon monoxide alarms when you change the clocks.',
    'A tune-up before the season starts catches small problems before they become no-heat calls.',
  ],
  restaurant: [
    'Catering for a group? Order a few days ahead so the kitchen can plan.',
    'Tell us about allergies when you order so a manager can talk you through the options.',
    'Pickup orders are quickest when you call ahead.',
    'Weekday afternoons are usually the quietest time to stop in.',
  ],
  retail: [
    'Bring the old part with you; matching it on the counter is faster than describing it.',
    'Measure twice before you buy glass or screen material.',
    'Test smoke and carbon monoxide alarms when you change the clocks.',
    'A paint sample the size of a quarter is enough for a color match.',
  ],
};

const BEHIND_THE_SCENES = {
  'hair-salon': ['How a color consultation works, step by step', 'Setting up the stations before the first client', 'The patch test: what it is and why we suggest it'],
  barbershop: ['Cleaning and setting up the clippers each morning', 'What a hot towel shave involves', 'A time-lapse of a fade from start to finish'],
  'nail-salon': ['How tools are cleaned and sterilized between clients', 'Mixing a custom polish color', 'Sketching a nail art design before painting'],
  'home-services': ['What a technician checks during a tune-up', "A look inside a service van's parts shelves", 'How the office plans the day\'s arrival windows'],
  restaurant: ['Pressing tortillas in the morning', 'Prepping salsas before opening', 'Setting up a catering taco bar'],
  retail: ['Cutting a key while you wait', 'Mixing and matching a paint color', 'Unpacking the new seasonal stock'],
};

/** US seasonal moments. `types` lists the business types each one suits ("all" for everyone). */
export const US_MOMENTS = Object.freeze([
  { id: 'new-year', name: "New Year's Day", date: (y) => new Date(Date.UTC(y, 0, 1)), types: ['all'], angle: 'Holiday hours, plus a fresh-start message for the new year.', post: 'Happy New Year from all of us at {name}. Thank you for a great year, and we look forward to seeing you in the new one.' },
  { id: 'valentines', name: "Valentine's Day", date: (y) => new Date(Date.UTC(y, 1, 14)), types: ['hair-salon', 'barbershop', 'nail-salon', 'restaurant'], angle: 'Date-night looks, gift cards or a dinner-for-two angle.', post: 'Valentine\'s Day is on its way. If you\'re planning something special, book ahead so we can fit you in.' },
  { id: 'super-bowl', name: 'Super Bowl Sunday', date: (y) => nthWeekdayOfMonth(y, 1, 0, 2), types: ['restaurant', 'retail'], angle: 'Party trays and game-day supplies; order-ahead reminder.', post: 'Game day is coming. If you\'re hosting, plan ahead and order early.' },
  { id: 'dst-start', name: 'Clocks spring forward', date: (y) => nthWeekdayOfMonth(y, 2, 0, 2), types: ['home-services', 'retail'], angle: 'Reminder to test smoke and carbon monoxide alarms.', post: 'Clocks spring forward this weekend. It\'s a good moment to test your smoke and carbon monoxide alarms.' },
  { id: 'spring', name: 'First day of spring', date: (y) => new Date(Date.UTC(y, 2, 20)), types: ['home-services', 'retail', 'nail-salon', 'hair-salon'], angle: 'Spring refresh: AC tune-ups, garden and cleaning supplies, lighter looks.', post: 'Spring is here. A good time to get ahead of the season.' },
  { id: 'cinco-de-mayo', name: 'Cinco de Mayo', date: (y) => new Date(Date.UTC(y, 4, 5)), types: ['restaurant'], angle: 'Catering and group orders; a respectful note about the date\'s history.', post: 'Cinco de Mayo is coming up. Planning a get-together? Call ahead for group orders.' },
  { id: 'mothers-day', name: "Mother's Day", date: (y) => nthWeekdayOfMonth(y, 4, 0, 2), types: ['hair-salon', 'nail-salon', 'restaurant', 'retail'], angle: 'Gift cards and treat-yourself appointments; book-ahead reminder.', post: 'Mother\'s Day is coming up. If you\'re planning a visit, book ahead; it\'s one of the busiest weekends of the spring.' },
  { id: 'memorial-day', name: 'Memorial Day', date: (y) => nthWeekdayOfMonth(y, 4, 1, -1), types: ['all'], angle: 'Holiday hours and a respectful remembrance message.', post: 'Remembering those who served and gave their lives. Please check our hours before visiting over the holiday weekend.' },
  { id: 'graduation', season: true, name: 'Graduation and prom season', date: (y) => new Date(Date.UTC(y, 5, 1)), types: ['hair-salon', 'barbershop', 'nail-salon', 'restaurant'], angle: 'Book-early reminder for event looks and party catering.', post: 'Graduations and proms are around the corner. Book early to get the time that suits you.' },
  { id: 'fathers-day', name: "Father's Day", date: (y) => nthWeekdayOfMonth(y, 5, 0, 3), types: ['barbershop', 'retail', 'restaurant'], angle: 'Gift cards, grooming and tool gift ideas.', post: 'Father\'s Day is coming up. Looking for an idea? Stop in and ask us.' },
  { id: 'summer', name: 'First day of summer', date: (y) => new Date(Date.UTC(y, 5, 21)), types: ['home-services', 'retail'], angle: 'Heat readiness: AC checks, fans and outdoor supplies.', post: 'Summer is here. Get ready before the first heat wave.' },
  { id: 'independence-day', name: 'Independence Day', date: (y) => new Date(Date.UTC(y, 6, 4)), types: ['all'], angle: 'Holiday hours, cookout catering or grilling supplies.', post: 'Happy Fourth of July from {name}. Please check our hours before visiting over the holiday.' },
  { id: 'back-to-school', season: true, name: 'Back to school', date: (y) => new Date(Date.UTC(y, 7, 20)), types: ['hair-salon', 'barbershop', 'nail-salon', 'retail'], angle: 'Back-to-school cuts and dorm or classroom supplies.', post: 'Back-to-school season is here. Beat the rush and plan ahead.' },
  { id: 'labor-day', name: 'Labor Day', date: (y) => nthWeekdayOfMonth(y, 8, 1, 1), types: ['all'], angle: 'Holiday hours and an end-of-summer message.', post: 'Happy Labor Day to everyone who keeps our town running. Please check our hours before visiting over the holiday weekend.' },
  { id: 'fall', name: 'First day of fall', date: (y) => new Date(Date.UTC(y, 8, 22)), types: ['home-services', 'retail', 'hair-salon'], angle: 'Furnace tune-ups, leaf cleanup supplies, fall color.', post: 'Fall is here. A good time to get ready for the colder months.' },
  { id: 'taco-day', name: 'National Taco Day (informal observance)', date: (y) => new Date(Date.UTC(y, 9, 4)), types: ['restaurant'], angle: 'A light-hearted post about your tacos.', post: 'It\'s National Taco Day, an informal excuse to celebrate tacos. Come by and celebrate with us.' },
  { id: 'halloween', name: 'Halloween', date: (y) => new Date(Date.UTC(y, 9, 31)), types: ['nail-salon', 'restaurant', 'retail', 'barbershop'], angle: 'Seasonal nail art, costume-day posts, decorations.', post: 'Happy Halloween from {name}.' },
  { id: 'dst-end', name: 'Clocks fall back', date: (y) => nthWeekdayOfMonth(y, 10, 0, 1), types: ['home-services', 'retail'], angle: 'Reminder to test smoke and carbon monoxide alarms and change filters.', post: 'Clocks fall back this weekend. It\'s a good moment to test your smoke and carbon monoxide alarms.' },
  { id: 'veterans-day', name: 'Veterans Day', date: (y) => new Date(Date.UTC(y, 10, 11)), types: ['all'], angle: 'A thank-you message. Only mention a discount if you actually offer one.', post: 'Thank you to every veteran in our community for your service.' },
  { id: 'thanksgiving', name: 'Thanksgiving', date: (y) => nthWeekdayOfMonth(y, 10, 4, 4), types: ['all'], angle: 'Holiday hours and a thank-you to customers.', post: 'Thank you to everyone who supported {name} this year. Please check our holiday hours before visiting Thanksgiving week.' },
  { id: 'small-business-saturday', name: 'Small Business Saturday', date: (y) => addDays(nthWeekdayOfMonth(y, 10, 4, 4), 2), types: ['all'], angle: 'Invite neighbors to shop local; feature your team.', post: 'Small Business Saturday is a day to shop local. We\'d love to see you at {name}.' },
  { id: 'holiday-season', season: true, name: 'Holiday season', date: (y) => new Date(Date.UTC(y, 11, 8)), types: ['hair-salon', 'barbershop', 'nail-salon', 'restaurant', 'retail'], angle: 'Gift cards, holiday hours, and anything you already offer for parties or gifts.', post: 'The holidays are a busy time here. If you\'re planning a visit before the end of the year, reach out early.' },
  { id: 'winter', name: 'First day of winter', date: (y) => new Date(Date.UTC(y, 11, 21)), types: ['home-services', 'retail'], angle: 'No-heat prevention, ice melt and snow supplies.', post: 'Winter starts this week. Get ready before the first big cold snap.' },
  { id: 'christmas', name: 'Christmas Day', date: (y) => new Date(Date.UTC(y, 11, 25)), types: ['all'], angle: 'Holiday hours and a seasonal thank-you.', post: 'Planning ahead for Christmas week? Please check our holiday hours before you come in. Thank you for supporting a local business this year.' },
  { id: 'new-years-eve', name: "New Year's Eve", date: (y) => new Date(Date.UTC(y, 11, 31)), types: ['hair-salon', 'nail-salon', 'barbershop', 'restaurant'], angle: 'Party looks and group orders; book-ahead reminder.', post: 'Ringing in the new year? Plan ahead and book early; the last week of the year fills up fast.' },
]);

/** Moments between two dates (inclusive) that suit the business type. */
export function momentsInRange(businessType, from, to) {
  const start = startOfDay(requireLocal(from, 'from'));
  const end = startOfDay(requireLocal(to, 'to'));
  const out = [];
  for (let year = start.getUTCFullYear(); year <= end.getUTCFullYear(); year += 1) {
    for (const moment of US_MOMENTS) {
      if (!moment.types.includes('all') && !moment.types.includes(businessType)) continue;
      const date = moment.date(year);
      if (date >= start && date <= end) out.push({ id: moment.id, name: moment.name, date: formatDate(date), season: moment.season === true, angle: moment.angle, post: moment.post });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function town(business) {
  const parts = String(business.address).split(',').map((p) => p.trim());
  return parts.length >= 2 ? parts[parts.length - 2] : '';
}

function callToAction(business, channel) {
  const phone = business.phone;
  switch (business.type) {
    case 'restaurant': return `Call ${phone} for pickup orders and catering.`;
    case 'retail': return `Questions? Call the counter at ${phone}.`;
    case 'home-services': return channel === 'email' ? `Call ${phone} or use the request form on our website to book.` : `Call ${phone} to book.`;
    default: return `Book online or call ${phone}.`;
  }
}

function hashtagsFor(business, extra = []) {
  const place = town(business).replace(/[^A-Za-z]/g, '');
  return [place, ...HASHTAGS[business.type] ?? [], ...extra].filter(Boolean).map((t) => `#${t}`);
}

function lowerFirst(text) {
  return /^[A-Z]{2}/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1);
}

function priceText(service) {
  if (service.priceType === 'quote') return `Pricing: ${service.priceNote}.`;
  if (service.priceType === 'free') return 'No charge.';
  return `${service.priceType === 'from' ? 'From ' : ''}${formatMoney(service.price)}${service.unit ? ` ${service.unit}` : ''}.`;
}

function giftCardLine(business) {
  const faq = (business.faqs ?? []).find((f) => (f.keywords ?? []).some((k) => /gift card/.test(k)));
  return faq ? faq.a : null;
}

/** A seasonal post: customer-facing text, with the owner's angle kept as a note. */
function momentContent(moment, business, postDate) {
  const dateText = formatDayHuman(requireLocal(moment.date));
  const when = postDate && moment.date < formatDate(postDate) ? 'was' : 'is';
  let body = (moment.post ?? `${moment.name} ${when} on ${dateText}.`).replaceAll('{name}', business.name);
  if (moment.id === 'holiday-season' && giftCardLine(business)) body += ` ${giftCardLine(business)}`;
  return {
    topic: moment.season ? moment.name : `${moment.name} (${dateText})`,
    body,
    photoIdea: 'A seasonal photo of your own space or work, not a stock image.',
    notes: [`Idea for this moment: ${moment.angle}`, 'Confirm your holiday hours before posting, and only mention an offer you have decided to run.'],
  };
}

function pillarContent(pillar, business, rng, used) {
  const pickFresh = (list, key) => {
    const fresh = list.filter((item) => !used.has(`${key}:${JSON.stringify(item)}`));
    const choice = (fresh.length ? fresh : list)[Math.floor(rng() * (fresh.length ? fresh : list).length)];
    used.add(`${key}:${JSON.stringify(choice)}`);
    return choice;
  };
  switch (pillar) {
    case 'service-spotlight': {
      const service = pickFresh(business.services.filter((s) => s.description), 'service');
      return {
        topic: service.name,
        body: `Spotlight: ${service.name}. ${service.description} ${priceText(service)}`,
        photoIdea: `A clear photo related to the ${lowerFirst(service.name)}, taken on site (with written permission from anyone shown).`,
      };
    }
    case 'tip': {
      const tip = pickFresh(TIPS[business.type] ?? TIPS.retail, 'tip');
      return { topic: `A quick tip from ${business.name}`, body: `Quick tip from the ${STAFF_NOUN[business.type]}: ${lowerFirst(tip)}`, photoIdea: 'A simple close-up that shows the tip in action.' };
    }
    case 'behind-the-scenes': {
      const idea = pickFresh(BEHIND_THE_SCENES[business.type] ?? [], 'bts');
      return { topic: idea, body: `Behind the scenes at ${business.name}: ${lowerFirst(idea)}.`, photoIdea: 'A short video or 3-photo carousel; no customers in frame unless they agree.' };
    }
    case 'meet-the-team': {
      const member = pickFresh(business.staff?.team ?? ['our team'], 'team');
      const name = String(member).replace(/\s*\(.*\)$/, '');
      return {
        topic: `Meet ${name}`,
        body: `Meet ${name}, part of the team at ${business.name}. Next time you're in, say hello.`,
        photoIdea: `A friendly photo of ${name} at work.`,
        notes: [`Ask ${name} for a sentence in their own words and permission to post their photo.`],
      };
    }
    case 'faq': {
      const faq = pickFresh(business.faqs, 'faq');
      return { topic: faq.q, body: `A question we hear a lot: "${faq.q}" ${faq.a}`, photoIdea: 'A text graphic with the question, or a photo that shows the answer.' };
    }
    case 'highlight':
    default: {
      const highlight = pickFresh(business.marketing?.highlights ?? [business.description], 'highlight');
      return { topic: highlight, body: `Something we're proud of at ${business.name}: ${lowerFirst(highlight)}.`, photoIdea: 'A photo that shows this in real life rather than a stock image.' };
    }
  }
}

function formatForChannel(channel, business, body, { hashtags = [], subject = '' } = {}) {
  const cta = callToAction(business, channel);
  switch (channel) {
    case 'instagram':
      return `${body}\n\n${cta}\n\n${hashtagsFor(business, hashtags).join(' ')}`;
    case 'google-business-profile':
      return `${body} ${cta}`;
    case 'email':
      return `Subject: ${subject || business.name}\n\nHi neighbor,\n\n${body}\n\n${cta}\n\n${business.tone?.signOff ?? business.name}`;
    case 'facebook':
    default:
      return `${body}\n\n${cta}`;
  }
}

/** Draft one social post for a pillar (or a seasonal moment) on a channel. */
export function draftSocialPost(business, { channel = 'instagram', pillar = 'service-spotlight', moment = null, seed = 'post' } = {}) {
  if (!CHANNELS[channel]) throw new Error(`Unknown channel "${channel}". Use one of: ${Object.keys(CHANNELS).join(', ')}`);
  if (!PILLARS[pillar]) throw new Error(`Unknown pillar "${pillar}". Use one of: ${Object.keys(PILLARS).join(', ')}`);
  const rng = createRng(`${business.id}:${channel}:${pillar}:${seed}`);
  let content;
  if (pillar === 'seasonal' || moment) {
    const m = moment ?? momentsInRange(business.type, '2026-01-01', '2026-12-31')[0];
    content = momentContent(m, business, null);
  } else {
    content = pillarContent(pillar, business, rng, new Set());
  }
  return {
    channel,
    channelLabel: CHANNELS[channel],
    pillar: moment ? 'seasonal' : pillar,
    pillarLabel: PILLARS[moment ? 'seasonal' : pillar],
    topic: content.topic,
    text: formatForChannel(channel, business, content.body, { subject: content.topic }),
    photoIdea: content.photoIdea,
    notes: content.notes ?? [],
    status: 'draft',
    label: DRAFT_LABEL,
  };
}

const WEEKDAY_FALLBACK = ['tue', 'thu', 'sat', 'mon', 'wed', 'fri', 'sun'];

/**
 * A content calendar of draft posts.
 * @param {object} business profile
 * @param {object} options
 * @param {string} options.start first week (moved to the Monday on or after this date)
 * @param {number} [options.weeks=4] 1 to 12
 * @param {number} [options.postsPerWeek=3] 1 to 5
 * @param {string[]} [options.channels] defaults to the profile's marketing channels
 * @param {string} [options.seed] change it for a different (still deterministic) mix
 */
export function buildContentCalendar(business, { start, weeks = 4, postsPerWeek = 3, channels, seed } = {}) {
  if (!start) throw new Error('A start date is required (YYYY-MM-DD).');
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) throw new Error('weeks must be a whole number from 1 to 12.');
  if (!Number.isInteger(postsPerWeek) || postsPerWeek < 1 || postsPerWeek > 5) throw new Error('postsPerWeek must be a whole number from 1 to 5.');
  const chosenChannels = channels?.length ? channels : (business.marketing?.channels ?? ['facebook']);
  for (const c of chosenChannels) if (!CHANNELS[c]) throw new Error(`Unknown channel "${c}". Use one of: ${Object.keys(CHANNELS).join(', ')}`);

  const firstMonday = nextMonday(requireLocal(start, 'start'), { inclusive: true });
  const seedText = seed ?? `${business.id}:${formatDate(firstMonday)}`;
  const rng = createRng(seedText);
  const preferredDays = [...(business.marketing?.postingDays ?? []), ...WEEKDAY_FALLBACK]
    .filter((d, i, all) => all.indexOf(d) === i).slice(0, postsPerWeek)
    .sort((a, b) => ((WEEKDAY_KEYS.indexOf(a) + 6) % 7) - ((WEEKDAY_KEYS.indexOf(b) + 6) % 7));

  const endDate = addDays(firstMonday, weeks * 7 - 1);
  const moments = momentsInRange(business.type, formatDate(firstMonday), formatDate(addDays(endDate, 7)));
  const usedMoments = new Set();
  const used = new Set();
  const regularPillars = ['service-spotlight', 'tip', 'behind-the-scenes', 'meet-the-team', 'faq', 'highlight'];
  const entries = [];
  let channelTurn = Math.floor(rng() * chosenChannels.length);

  for (let w = 0; w < weeks; w += 1) {
    const weekStart = addDays(firstMonday, w * 7);
    const weekEnd = addDays(weekStart, 13);
    const pillars = shuffled(rng, regularPillars);
    // The nearest upcoming moment (this week or next) takes the first slot of the week.
    const moment = moments.find((m) => !usedMoments.has(m.id) && m.date >= formatDate(weekStart) && m.date <= formatDate(weekEnd));
    preferredDays.forEach((dayKey, slot) => {
      const date = addDays(weekStart, (WEEKDAY_KEYS.indexOf(dayKey) + 6) % 7);
      const channel = chosenChannels[channelTurn % chosenChannels.length];
      channelTurn += 1;
      let content;
      let pillar;
      if (slot === 0 && moment) {
        usedMoments.add(moment.id);
        pillar = 'seasonal';
        content = momentContent(moment, business, date);
      } else {
        pillar = pillars[slot % pillars.length];
        content = pillarContent(pillar, business, rng, used);
      }
      entries.push({
        week: w + 1,
        date: formatDate(date),
        day: WEEKDAY_NAMES[date.getUTCDay()],
        channel,
        channelLabel: CHANNELS[channel],
        pillar,
        pillarLabel: PILLARS[pillar],
        topic: content.topic,
        moment: pillar === 'seasonal' ? moment.name : null,
        text: formatForChannel(channel, business, content.body, { subject: content.topic }),
        photoIdea: content.photoIdea,
        notes: content.notes ?? [],
        status: 'draft',
      });
    });
  }

  return {
    businessId: business.id,
    start: formatDate(firstMonday),
    end: formatDate(endDate),
    weeks,
    channels: chosenChannels,
    seed: seedText,
    momentsConsidered: moments,
    entries,
    label: DRAFT_LABEL,
  };
}

const PROMO_IDEAS = {
  'holiday-season': (b) => (giftCardLine(b) ? 'Promote gift cards as last-minute gifts, and post your holiday hours early.' : 'Feature gift ideas from what you already sell, and post your holiday hours early.'),
  'small-business-saturday': (b) => `Invite neighbors in to meet the team at ${b.name}; pair it with a simple in-store or in-shop moment rather than a deep discount.`,
  thanksgiving: () => 'Thank customers by name in a post (with permission) and share your holiday hours a week ahead.',
  'new-years-eve': (b) => `Open a short booking window for party-ready ${b.type === 'restaurant' ? 'group orders' : 'appointments'} and remind people to book early.`,
  winter: (b) => (b.type === 'home-services'
    ? 'Remind customers to book a furnace tune-up before the coldest weeks, and share the emergency line.'
    : 'Feature winter essentials near the entrance and post a "ready for the first snow" checklist.'),
  'mothers-day': () => 'Offer gift cards in a simple card envelope and post a book-ahead reminder two weeks before.',
  'fathers-day': () => 'Post a short gift guide built from things you already sell or do.',
  'back-to-school': () => 'Run a back-to-school post series and remind families to book early for the rush.',
  spring: (b) => (b.type === 'home-services' ? 'Promote AC tune-ups before the first hot week.' : 'Run a spring refresh post series featuring your most-booked services.'),
  fall: (b) => (b.type === 'home-services' ? 'Promote furnace tune-ups and maintenance plans before the first cold snap.' : 'Run a fall post series featuring seasonal services or stock.'),
};

/** Seasonal promotion ideas for a month and the month after. No numbers are invented. */
export function seasonalPromotions(business, { year, month }) {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('month must be 1 to 12');
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const to = formatDate(addDays(new Date(Date.UTC(year, month + 1, 1)), -1));
  return momentsInRange(business.type, from, to).map((m) => ({
    moment: m.name,
    date: m.date,
    season: m.season,
    idea: PROMO_IDEAS[m.id] ? PROMO_IDEAS[m.id](business) : m.angle,
    checks: [
      'Decide whether a discount fits your margins before offering one; an idea is not a commitment.',
      'Confirm hours, stock and staffing for the date.',
      'Use only real photos and real offers.',
    ],
    label: DRAFT_LABEL,
  }));
}

const GENERAL_IDEAS = [
  { idea: 'Keep your Google Business Profile hours, holiday hours and photos current.', why: 'It is often the first thing people check before calling or visiting.', effort: 'Low', channel: 'google-business-profile' },
  { idea: 'Ask happy customers for a review in person, with a small printed card at checkout.', why: 'A direct, personal ask works better than a generic email. Do not offer rewards for reviews; review platforms forbid it.', effort: 'Low', channel: 'in-person' },
  { idea: 'Reply to every review, good or bad, within a few days.', why: 'Future customers read the replies as much as the reviews.', effort: 'Low', channel: 'google-business-profile' },
  { idea: 'Start a simple email list with clear sign-up consent at checkout.', why: 'You own the list, unlike social media followers.', effort: 'Medium', channel: 'email' },
  { idea: 'Post the same core message on fewer channels, more consistently.', why: 'Three steady posts a week on one or two channels beats sporadic posting everywhere.', effort: 'Low', channel: 'social' },
  { idea: 'Partner with a nearby business for a joint post or event.', why: 'You reach each other\'s customers at no cost.', effort: 'Medium', channel: 'local' },
];

const TYPE_IDEAS = {
  'hair-salon': [
    { idea: 'Before-and-after photo series (only with written client permission).', why: 'Results are what people are buying.', effort: 'Low', channel: 'instagram' },
    { idea: 'Rebook at checkout with a reminder card showing the suggested next visit.', why: 'Most repeat visits are decided at the front desk.', effort: 'Low', channel: 'in-person' },
  ],
  barbershop: [
    { idea: 'Post the current walk-in wait time on busy days.', why: 'It turns "maybe later" into a visit now.', effort: 'Low', channel: 'instagram' },
    { idea: 'Feature a "cut of the week" with the barber who did it.', why: 'Shows range and builds loyalty to individual barbers.', effort: 'Low', channel: 'instagram' },
  ],
  'nail-salon': [
    { idea: 'Monthly nail art theme with a small gallery of designs.', why: 'Gives clients a reason to book something new.', effort: 'Low', channel: 'instagram' },
    { idea: 'Explain your cleaning and sterilization routine in a short video.', why: 'Hygiene is a top concern for new clients.', effort: 'Low', channel: 'instagram' },
  ],
  'home-services': [
    { idea: 'Send seasonal tune-up reminders to past customers who agreed to hear from you.', why: 'Maintenance customers become repair and replacement customers.', effort: 'Medium', channel: 'email' },
    { idea: 'Publish a plain-language "what to do if your heat stops" checklist.', why: 'Useful, shareable, and it puts your emergency number in front of people.', effort: 'Low', channel: 'facebook' },
  ],
  restaurant: [
    { idea: 'Post a catering menu one-pager for offices and parties.', why: 'Catering orders are larger than walk-in orders.', effort: 'Medium', channel: 'email' },
    { idea: 'Feature one dish a week with a photo from the kitchen.', why: 'Food photos taken on site outperform stock images.', effort: 'Low', channel: 'instagram' },
  ],
  retail: [
    { idea: 'A weekly "project of the week" post using items you stock.', why: 'Turns browsing into a shopping list.', effort: 'Low', channel: 'facebook' },
    { idea: 'Seasonal checklists (winter prep, spring garden) printed at the counter and posted online.', why: 'Helpful content that also sells.', effort: 'Low', channel: 'in-person' },
  ],
};

export function marketingIdeas(business) {
  return [...(TYPE_IDEAS[business.type] ?? []), ...GENERAL_IDEAS].map((idea) => ({ ...idea, label: DRAFT_LABEL }));
}

/** Month name, 1 = January. */
export function monthName(month) {
  return MONTH_NAMES[month - 1];
}
