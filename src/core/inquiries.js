// Customer inquiry management: classify, prioritize, flag for a person, and draft a reply.
//
// Classification is a transparent keyword/rule score, not a model. Every rule that fired
// is returned as a "signal" so the owner can see exactly why a message was sorted the way
// it was. Replies are assembled only from facts in the business profile and always end
// as a draft that a person must approve.

import {
  addDays, capitalize, formatTime12, joinList, normalizeForMatch, parseLocal,
  WEEKDAY_KEYS, WEEKDAY_NAMES,
} from './util.js';
import {
  allowedPriceAmounts, dollarAmountsIn, findFaqsInText, findServicesInText, formatServicePrice,
  hoursFor, hoursSummary,
} from './business.js';
import { containsSensitiveIds } from './privacy.js';

export const CATEGORIES = Object.freeze({
  booking: 'Booking request',
  pricing: 'Pricing question',
  hours_location: 'Hours or location',
  complaint: 'Complaint',
  reschedule_cancel: 'Reschedule or cancel',
  emergency: 'Emergency or urgent service',
  job_application: 'Job application',
  spam_other: 'Spam or other',
});

export const PRIORITY_ORDER = Object.freeze(['urgent', 'high', 'normal', 'low']);

export const DRAFT_MARKER = 'DRAFT — awaiting your approval. Nothing has been sent.';

// When two categories score the same, the more time-sensitive one is listed first.
const TIE_BREAK = ['emergency', 'complaint', 'reschedule_cancel', 'booking', 'pricing', 'hours_location', 'job_application', 'spam_other'];

const DAY_WORDS = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)';

// Hazards. "Do you sell smoke detectors?" is a shopping question, so detectors and alarms only
// count when they are going off.
const HAZARD_RE = /\b(smell (gas|of gas)|gas smell|smells (like|of) gas|gas leak|carbon monoxide(?! (detectors?|alarms?)\b)|(co|carbon monoxide|smoke) (alarm|detector)s? (is |are )?(going off|sounding|went off)|smoke(?! (detectors?|alarms?)\b)|sparking|sparks|burning smell|smells (like|of) burning|on fire|caught fire|electrical fire|electric shock)\b/;

/**
 * The scoring rules. Patterns run against normalized text (lower case, apostrophes removed).
 * Each rule counts once per message. `safety: true` rules keep full weight for every business.
 */
export const RULES = Object.freeze([
  // booking
  { id: 'booking-word', category: 'booking', weight: 2, label: 'Booking word (book, schedule, appointment, reservation)', pattern: /\b(book|booking|schedule|scheduling|appointment|appointments|appt|reserve|reservation|reservations)\b/ },
  { id: 'wants-to-come-in', category: 'booking', weight: 2, label: 'Asks to come in or set something up', pattern: /\b(can i|could i|can we|could we|id like to|i would like to|we would like to|wed like to|i want to|we want to|looking to|hoping to|trying to|can she|can he|can my)\s+(get|come in|book|schedule|make|set up|grab|reserve|bring|have)\b/ },
  { id: 'availability', category: 'booking', weight: 2, label: 'Asks about availability', pattern: /\b(availability|available|any openings|openings|open slots?|any slots?|anything (open|available)|fit me in|squeeze me in|get me in|fit us in|room for)\b/ },
  { id: 'day-mention', category: 'booking', weight: 1, label: 'Mentions a day', pattern: new RegExp(`\\b(today|tonight|tomorrow|this (morning|afternoon|evening|week|weekend)|next (week|${DAY_WORDS})|${DAY_WORDS})\\b`) },
  { id: 'time-mention', category: 'booking', weight: 1, label: 'Mentions a time', pattern: /\b\d{1,2}(:\d{2})?\s?(am|pm)\b|\b(at|around) \d{1,2}(:\d{2})?(?=\s*($|[.,!?;)]|or\b|on\b|with\b|for\b|tomorrow|today|tonight|this\b|next\b|ish\b|oclock))/ },
  { id: 'group-or-order', category: 'booking', weight: 2, label: 'Table, catering or order request', pattern: /\b(table for|party of|for \d+ (people|guests|of us)|about \d+ (people|guests)|catering|cater|taco bar|pickup order|order for pickup|place an order|pre-?order|set aside|hold one)\b/ },
  { id: 'service-visit', category: 'booking', weight: 2, label: 'Asks for a visit or a job to be done', pattern: /\b(can|could|would) you (please )?(fix|repair|tune|look at|take a look|come (out|by|over)|install|service|deliver|sharpen|match|send (someone|a tech|a technician|somebody))\b|\b(can|could) (someone|somebody|a tech|a technician) (come|stop by|take a look)\b/ },
  { id: 'estimate-visit', category: 'booking', weight: 3, label: 'Asks to set up an estimate visit', pattern: /\b(schedule|book|set up|arrange|get|need|want) (a |an )?(free )?(in-home )?(estimate|quote)\b/ },

  // pricing
  { id: 'how-much', category: 'pricing', weight: 3, label: '"How much"', pattern: /\bhow much\b/ },
  { id: 'price-word', category: 'pricing', weight: 3, label: 'Price word (price, cost, rate)', pattern: /\b(price|prices|pricing|priced|cost|costs|rate|rates)\b/ },
  { id: 'charge-word', category: 'pricing', weight: 2, label: 'Charge or fee', pattern: /\b(charge|charges|fee|fees)\b/ },
  { id: 'dollar-amount', category: 'pricing', weight: 1, label: 'Dollar amount', pattern: /\$\s?\d[\d,.]*/ },
  { id: 'quote-word', category: 'pricing', weight: 1, label: 'Quote or estimate', pattern: /\b(quote|quotes|estimate|estimates)\b/ },
  { id: 'deal-word', category: 'pricing', weight: 2, label: 'Discount or deal', pattern: /\b(discount|discounts|coupon|coupons|deal|deals|specials?|promo|promotion|cheaper|expensive|afford|affordable)\b/ },

  // hours and location
  { id: 'hours-word', category: 'hours_location', weight: 3, label: '"Hours"', pattern: /\b(hours|opening hours|business hours)\b/ },
  { id: 'open-close', category: 'hours_location', weight: 2, label: 'Open or close', pattern: /\b(open|opens|opening|close|closes|closing|closed)\b/ },
  { id: 'are-you-open', category: 'hours_location', weight: 3, label: 'Asks whether the business is open', pattern: new RegExp(`\\b(are you|are you guys|you guys|is the (shop|store|salon|restaurant|kitchen|office)|is it) (open|closed)\\b|\\bstill open\\b|(?<!(anything|something|any time|anytime) )\\bopen (on|this|today|tomorrow|late|early|holidays?|${DAY_WORDS}s?)\\b`) },
  { id: 'what-time', category: 'hours_location', weight: 2, label: 'Asks what time', pattern: /\bwhat time (do|does|are|is|will)\b|\bhow late\b|\bhow early\b|\buntil what time\b/ },
  { id: 'location', category: 'hours_location', weight: 3, label: 'Location, directions or parking', pattern: /\b(where are you|where is the|where is your|your address|address is|located|location|directions|parking|where (do|can|should) i park|how do i get there)\b/ },
  { id: 'holiday', category: 'hours_location', weight: 1, label: 'Mentions a holiday', pattern: /\b(holiday|holidays|thanksgiving|christmas|christmas eve|new years|labor day|memorial day|fourth of july|july 4th|black friday)\b/ },

  // complaint
  { id: 'negative-words', category: 'complaint', weight: 3, label: 'Negative experience words', pattern: /\b(disappointed|disappointing|unhappy|upset|angry|frustrated|furious|terrible|awful|horrible|worst|rude|unprofessional|ruined|botched|uneven|lopsided|patchy|sloppy|rushed|never again|unacceptable|not acceptable|gross|disgusting|not happy|wasnt happy|not satisfied|poor service|bad experience|not coming back|wont be back|never coming back|ripped off|rip off|ridiculous)\b/ },
  { id: 'complaint-word', category: 'complaint', weight: 3, label: 'Complaint or asks for a manager', pattern: /\b(complain|complaint|complaints|speak to (a |the )?(manager|owner)|speak with (a |the )?(manager|owner)|talk to (a |the )?(manager|owner))\b/ },
  { id: 'refund-word', category: 'complaint', weight: 3, label: 'Refund or billing dispute', pattern: /\b(refund|refunded|money back|charged twice|double charged|overcharged|chargeback|dispute)\b/ },
  { id: 'long-wait', category: 'complaint', weight: 2, label: 'Long wait', pattern: /\b(waited|waiting|wait(ed)? for) (over |more than |almost |nearly )?(\d+|an|a|two|three) (minutes?|mins?|hours?|days?|weeks?)\b/ },
  { id: 'wrong-order', category: 'complaint', weight: 2, label: 'Wrong, missing or cold order', pattern: /\b(wrong order|order was wrong|got (it|my order) wrong|were missing|was missing|missing from (my|the|our) order|(food|order|it all|everything|the rest) (was|were|arrived|came) cold|forgot (my|the|our))\b/ },
  { id: 'still-broken', category: 'complaint', weight: 2, label: 'Problem still not fixed', pattern: /\bstill (not|isnt|is not|doesnt|does not|hasnt|has not|havent|have not|no|wont)\b/ },
  { id: 'fix-request', category: 'complaint', weight: 2, label: 'Asks for something to be put right', pattern: /\b(please fix (this|it)|fix this|make (this|it) right|put (this|it) right|not right)\b/ },
  { id: 'staff-did', category: 'complaint', weight: 1, label: 'Something a staff member did', pattern: /\b(your|my|the) (tech|technician|guy|stylist|barber|staff|employee|cashier|server|nail tech) (was|were|did|didnt|left|nicked|cut|burned|broke|damaged|scratched)\b/ },
  { id: 'review-threat', category: 'complaint', weight: 2, label: 'Mentions a bad review', pattern: /\b(leave a (bad |negative )?review|bad review|negative review|report you|tell everyone)\b/ },

  // reschedule or cancel
  { id: 'reschedule', category: 'reschedule_cancel', weight: 4, label: 'Reschedule or move an appointment', pattern: /\b(reschedule|rescheduling|re-schedule|rebook|move my|(move|change|switch|push back) (my|our|the) ([a-z0-9:]+ ){0,2}(appointment|appt|booking|reservation|time|order|window|visit)|switch my|push (back )?my|different (day|time))\b/ },
  { id: 'cancel', category: 'reschedule_cancel', weight: 4, label: 'Cancel', pattern: /\b(cancel|cancels|canceling|cancelling|cancellation|cancelled|canceled)\b/ },
  { id: 'cant-make-it', category: 'reschedule_cancel', weight: 3, label: 'Cannot make it', pattern: /\b(cant make it|cannot make it|wont be able to make|wont make it|not going to make it|cant come in|unable to (make|come|attend)|something came up)\b/ },
  { id: 'running-late', category: 'reschedule_cancel', weight: 3, label: 'Running late', pattern: /\b(running (about |a few |a little |\d+ )*(minutes? |mins? )?(late|behind)|be late|be a few minutes late|stuck in traffic|be there in \d+)\b/ },
  { id: 'my-appointment', category: 'reschedule_cancel', weight: 2, label: 'Refers to an existing booking', pattern: /\b(my|our) ([a-z0-9:-]+ ){0,3}(appointment|appt|booking|reservation|order)\b/ },

  // emergency or urgent service
  { id: 'urgent-word', category: 'emergency', weight: 3, label: 'Emergency or urgent', pattern: /\b(emergency|urgent|urgently)\b/ },
  { id: 'no-heat', category: 'emergency', weight: 4, label: 'No heat', pattern: /\b(no heat|no heating|without heat|heat (is |isnt |is not )?(out|off|not working|not coming on|stopped)|furnace (stopped|died|quit|is out|went out|not working|isnt working|wont (turn on|start|come on|kick on))|boiler (stopped|died|not working|isnt working)|heater (stopped|died|not working|isnt working))\b/ },
  { id: 'no-cooling', category: 'emergency', weight: 3, label: 'No cooling', pattern: /\b(no (ac|a\/c|air conditioning|cooling)|(ac|a\/c|air conditioner|air conditioning) (stopped|died|quit|is out|not working|isnt working|went out))\b/ },
  { id: 'hazard', category: 'emergency', weight: 5, safety: true, label: 'Gas, smoke, carbon monoxide or fire', pattern: HAZARD_RE },
  { id: 'water-leak', category: 'emergency', weight: 2, label: 'Leak or flooding', pattern: /\b(leak|leaking|leaks|flood|flooding|flooded|water everywhere|burst|frozen pipes?|pipes? (froze|frozen|burst))\b/ },
  { id: 'asap', category: 'emergency', weight: 1, label: 'As soon as possible', pattern: /\b(asap|right away|immediately|as soon as possible|right now)\b/ },
  { id: 'vulnerable', category: 'emergency', weight: 1, label: 'Vulnerable person mentioned', pattern: /\b(baby|infant|newborn|elderly|medical condition|oxygen)\b/ },
  { id: 'temperature', category: 'emergency', weight: 1, label: 'Temperature mentioned', pattern: /\b\d{2} degrees\b|\bfreezing\b/ },

  // job application
  { id: 'hiring', category: 'job_application', weight: 3, label: 'Hiring or open positions', pattern: /\b(hiring|job opening|job openings|positions? (open|available)|open positions?|openings? for (an? )?([a-z]+ )?(apprentices?|stylists?|barbers?|techs?|technicians?|assistants?|cooks?|servers?|cashiers?|staff|receptionists?))\b/ },
  { id: 'apply', category: 'job_application', weight: 3, label: 'Apply, application or resume', pattern: /\b(apply|applying|application|applications|resume|cv|cover letter)\b/ },
  { id: 'job-word', category: 'job_application', weight: 2, label: 'Job or work', pattern: /(?<!(great|good|nice|amazing|fantastic|excellent|awesome|wonderful|super) )\b(job|jobs|employment|work for you|work there|join your team|looking for ([a-z-]+ ){0,2}work|looking for a job|looking for a chair|chair open|chair rental|booth rental|rent a chair|rent a booth|rent chairs|commission)\b/ },
  { id: 'role-word', category: 'job_application', weight: 2, label: 'Names a staff role or schedule type', pattern: /\b(apprentices?|assistants?|receptionists?|front desk position|line cook|cooks|dishwasher|cashiers?|servers|part-time|part time|full-time|full time|internship)\b/ },
  { id: 'credentials', category: 'job_application', weight: 2, label: 'License or experience', pattern: /\b(licensed|my license|certified|cosmetologist|years of experience|\d+ years experience|years experience)\b/ },

  // spam or other
  { id: 'seo-pitch', category: 'spam_other', weight: 4, label: 'Marketing or SEO pitch', pattern: /\b(seo|search engine|first page of google|page one of google|rank(ing)? (higher )?on google|google ranking|web design|website design|redesign your website|more leads|leads for your business|grow your business|marketing agency|digital marketing|social media management|guaranteed results|instagram followers|real followers|more followers|\d+k? followers)\b/ },
  { id: 'scam-words', category: 'spam_other', weight: 4, label: 'Prize, crypto or payment scam words', pattern: /\b(crypto|bitcoin|investment opportunity|wire transfer|lottery|winner|you have won|youve won|been selected|congratulations|claim your|prize|gift card codes?|inheritance|beneficiary|verify your account|account (will be|has been) (suspended|compromised|locked)|avoid suspension)\b/ },
  { id: 'mass-mail', category: 'spam_other', weight: 3, label: 'Mass-mail phrasing', pattern: /\b(dear (sir|madam|sir or madam|business owner|owner)|kindly|act now|limited time offer|click here|unsubscribe|reply stop)\b/ },
  { id: 'vendor-pitch', category: 'spam_other', weight: 3, label: 'Vendor sales pitch', pattern: /\b(leading supplier|purchasing manager|wholesale prices|we are a leading|our company (offers|provides)|business proposal|partnership opportunity)\b/ },
  { id: 'link', category: 'spam_other', weight: 1, label: 'Contains a link', pattern: /https?:\/\/|www\./ },
]);

const HUMAN_PATTERNS = {
  hazard: HAZARD_RE,
  injury: /\b(reaction|rash|swelling|swollen|infection|infected|bleeding|bled|burned|burnt|burns|injury|injured|hurt|hurts|nicked|food poisoning|got sick|made (me|us|my \w+) sick|sick after|vomit|vomiting|throwing up|hospital|choking|slipped and fell|fell down|tripped over)\b/,
  allergy: /\b(allergy|allergies|allergic|anaphyla\w*|epipen|celiac)\b/,
  legal: /\b(lawyer|attorney|lawsuit|sue|suing|sued|legal action|small claims|health department|health inspector|board of health|state board|consumer affairs|better business bureau|bbb|discriminat\w*|harass\w*)\b/,
  refund: /\b(refund|refunded|money back|chargeback|charge back|dispute|charged twice|double charged|overcharged)\b/,
  spanish: /(?:^|[^a-zà-ÿ])(hola|gracias|por favor|quiero|tienen|tiene|cuanto|cuánto|cuesta|necesito|personas|buenos dias|buenas|reservar|cita|mañana|horario|abierto|ustedes|precio|opciones|vegetarianas)(?=$|[^a-zà-ÿ])/g,
  soon: /\b(today|tonight|tomorrow|asap|right away|as soon as possible|running late|running behind|be there in \d+)\b/,
  genericPrices: /\b(prices|price list|rates|menu|services)\b/,
};

function humanReason(code, text) {
  return { code, text };
}

/**
 * Classify one message.
 * @param {string} text the customer's message
 * @param {object} [options]
 * @param {object} [options.business] profile; enables business-aware weighting and service matching
 * @returns classification with scores, matched signals, priority and needsHuman reasons
 */
export function classifyInquiry(text, { business } = {}) {
  const raw = String(text ?? '');
  const norm = normalizeForMatch(raw);
  const offersEmergency = business ? business.emergency?.offered === true : true;

  const scores = Object.fromEntries(Object.keys(CATEGORIES).map((k) => [k, 0]));
  const signals = [];
  for (const rule of RULES) {
    const match = rule.pattern.exec(norm);
    if (!match) continue;
    // A business without an emergency service treats "urgent" as "soon", not as an emergency call-out.
    const weight = rule.category === 'emergency' && !offersEmergency && !rule.safety ? rule.weight / 2 : rule.weight;
    scores[rule.category] += weight;
    signals.push({ rule: rule.id, category: rule.category, label: rule.label, weight, matched: match[0] });
  }

  const ranked = [...TIE_BREAK].sort((a, b) => scores[b] - scores[a] || TIE_BREAK.indexOf(a) - TIE_BREAK.indexOf(b));
  const [first, second] = ranked;
  const top = scores[first];
  const runnerUp = scores[second];
  // A single weak signal (a day name, a time) is not enough to sort a message: it goes to "other".
  const category = top >= 2 ? first : 'spam_other';
  let confidence;
  if (top >= 4 && top - runnerUp >= 2) confidence = 'high';
  else if (top >= 2 && top - runnerUp >= 1) confidence = 'medium';
  else confidence = 'low';
  const secondary = top >= 2 && runnerUp >= 2 ? second : null;
  const likelySpam = category === 'spam_other' && scores.spam_other >= 3;

  const services = business ? findServicesInText(business, raw) : [];
  const reasons = [];
  if (category === 'complaint') reasons.push(humanReason('complaint', 'Complaint: the owner or a manager should reply personally.'));
  if (category === 'emergency') reasons.push(humanReason('emergency', 'Emergency or urgent service request: call the customer back by phone.'));
  if (HUMAN_PATTERNS.hazard.test(norm)) reasons.push(humanReason('safety', 'Possible gas, smoke, fire or carbon monoxide hazard.'));
  if (HUMAN_PATTERNS.injury.test(norm)) reasons.push(humanReason('health', 'Possible injury, reaction or illness.'));
  if (HUMAN_PATTERNS.allergy.test(norm)) reasons.push(humanReason('allergy', 'Allergy or dietary safety question: a manager should answer.'));
  if (HUMAN_PATTERNS.legal.test(norm)) reasons.push(humanReason('legal', 'Legal, regulatory or discrimination concern.'));
  if (HUMAN_PATTERNS.refund.test(norm)) reasons.push(humanReason('refund', 'Mentions a refund, charge or billing dispute.'));
  const sensitive = containsSensitiveIds(raw);
  if (sensitive.found) reasons.push(humanReason('sensitive-data', 'Contains a card or ID number: do not copy it into other tools.'));
  const spanishHits = new Set([...norm.matchAll(HUMAN_PATTERNS.spanish)].map((m) => m[1]));
  const languageHint = spanishHits.size >= 2 ? 'es' : null;
  if (languageHint) reasons.push(humanReason('language', 'May be written in Spanish: have a team member who reads Spanish reply.'));
  if (business && category === 'pricing' && services.length === 0 && !HUMAN_PATTERNS.genericPrices.test(norm)) {
    reasons.push(humanReason('unknown-item', 'Asks about something the profile does not list: a person should answer.'));
  }
  if (confidence === 'low' && !likelySpam) {
    reasons.push(humanReason('low-confidence', 'Low-confidence classification: the rules could not tell clearly what this message needs.'));
  }

  const codes = new Set(reasons.map((r) => r.code));
  let priority = 'normal';
  if (category === 'emergency' || codes.has('safety')) priority = 'urgent';
  else if (category === 'complaint' || ['legal', 'refund', 'health', 'allergy'].some((code) => codes.has(code))) priority = 'high';
  else if ((category === 'reschedule_cancel' || category === 'booking') && HUMAN_PATTERNS.soon.test(norm)) priority = 'high';
  else if (category === 'job_application' || likelySpam) priority = 'low';

  return {
    category,
    label: CATEGORIES[category],
    // What people see: spam_other splits into "Likely spam" and "Other".
    displayLabel: category !== 'spam_other' ? CATEGORIES[category] : (likelySpam ? 'Likely spam' : 'Other'),
    confidence,
    secondary,
    likelySpam,
    scores,
    signals,
    servicesMentioned: services.map((s) => s.name),
    priority,
    needsHuman: reasons.length > 0,
    humanReasons: reasons,
    languageHint,
    sensitiveData: sensitive.types,
  };
}

// ---------------------------------------------------------------- reply drafting

const NAME_STOPWORDS = new Set(['very', 'so', 'not', 'just', 'writing', 'calling', 'looking', 'interested', 'new',
  'sorry', 'here', 'hoping', 'trying', 'the', 'a', 'an', 'still', 'really', 'having', 'having', 'wondering', 'running']);

/** Best-effort first name from "This is Avery", "my name is Jo" or a sign-off like "Thanks, Jordan". */
export function detectCustomerName(text) {
  const t = String(text ?? '').trim();
  const patterns = [
    /\b(?:[Mm]y name is|[Tt]his is|I am|I'm|I’m)\s+([A-Z][a-z]{1,19})\b/,
    /(?:^|[\n.!?]\s*)(?:[Tt]hanks|[Tt]hank you|[Tt]hx|[Bb]est|[Cc]heers|[Rr]egards|[Ss]incerely)[,!.]*\s*[-–—]?\s*([A-Z][a-z]{1,19})\.?$/,
    /[-–—]\s*([A-Z][a-z]{1,19})\.?$/,
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (m && !NAME_STOPWORDS.has(m[1].toLowerCase())) return m[1];
  }
  return null;
}

function lowerFirst(name) {
  if (/^[A-Z]{2}/.test(name)) return name;
  return name.charAt(0).toLowerCase() + name.slice(1);
}

/** Sentences stating the profile price of each service. Never anything else. */
export function priceSentences(services) {
  return services.map((service) => {
    if (service.priceType === 'quote') return `For ${lowerFirst(service.name)}, the price is ${service.priceNote}.`;
    if (service.priceType === 'free') return `${service.name} is free.`;
    const duration = service.durationMinutes ? ` and takes about ${service.durationMinutes} minutes` : '';
    return `Our ${lowerFirst(service.name)} is ${formatServicePrice(service)}${duration}.`;
  });
}

function findDayMention(norm, now) {
  const relative = /\b(today|tonight|tomorrow)\b/.exec(norm);
  if (relative && now) {
    const date = relative[1] === 'tomorrow' ? addDays(now, 1) : now;
    const dayName = WEEKDAY_NAMES[date.getUTCDay()];
    return { key: WEEKDAY_KEYS[date.getUTCDay()], dayName, label: `${relative[1] === 'tonight' ? 'tonight' : relative[1]} (${dayName})` };
  }
  const named = new RegExp(`\\b(${DAY_WORDS})s?\\b`).exec(norm);
  if (named) {
    const dayName = capitalize(named[1]);
    return { key: named[1].slice(0, 3), dayName, label: dayName };
  }
  return null;
}

function dayHoursSentence(business, day) {
  const entry = hoursFor(business, day.key);
  if (!entry) return `You mentioned ${day.label}. We're closed on ${day.dayName}s.`;
  return `You mentioned ${day.label}. Our ${day.dayName} hours are ${formatTime12(entry.open)} to ${formatTime12(entry.close)}.`;
}

const SUBJECTS = {
  booking: 'Re: your booking request',
  pricing: 'Re: your question about prices',
  hours_location: 'Re: our hours and location',
  complaint: 'Re: your recent visit',
  reschedule_cancel: 'Re: your appointment',
  emergency: 'Re: your service request',
  job_application: 'Re: working with us',
  spam_other: 'Re: your message',
};

const HAZARD_GENERIC = "If you smell gas or smoke, or a carbon monoxide alarm is sounding, leave the building now and call 911 from outside.";
const INJURY_LINE = 'If a reaction or injury is painful or getting worse, please contact a doctor, or call 911 in an emergency.';
const CARD_LINE = "For your security, please don't send card numbers by email or message. A team member will contact you about payment.";

/**
 * Draft a reply from the business profile. Never sends anything.
 * @param {{ text: string, from?: { name?: string } }} inquiry
 * @param {object} business profile
 * @param {object} [options]
 * @param {object} [options.classification] reuse an existing classification
 * @param {string|null} [options.customerName] override the greeting name (null for "Hi there")
 * @param {string|Date} [options.now] reference time for "today"/"tomorrow"
 */
export function draftReply(inquiry, business, options = {}) {
  const text = String(inquiry?.text ?? '');
  const norm = normalizeForMatch(text);
  const classification = options.classification ?? classifyInquiry(text, { business });
  const now = options.now ? parseLocal(options.now) : null;
  const services = findServicesInText(business, text);
  const faqs = findFaqsInText(business, text);
  const day = findDayMention(norm, now);
  const codes = new Set(classification.humanReasons.map((r) => r.code));
  const name = options.customerName !== undefined
    ? options.customerName
    : (inquiry?.from?.name ?? detectCustomerName(text));
  const owner = business.staff?.owner;
  const factsUsed = [];
  const p = [];

  const useFaqs = (max = 2) => {
    const answers = faqs.slice(0, max).map((faq) => faq.a);
    if (answers.length) factsUsed.push('FAQ answer');
    return answers;
  };
  const usePrices = () => {
    const lines = priceSentences(services);
    if (lines.length) factsUsed.push('service prices');
    return lines;
  };

  switch (classification.category) {
    case 'booking': {
      p.push('Thanks for getting in touch.');
      const prices = usePrices();
      if (prices.length) p.push(prices.join(' '));
      p.push(...useFaqs(1));
      if (day) {
        p.push(dayHoursSentence(business, day));
        factsUsed.push('opening hours');
      }
      p.push(`I can't confirm availability from here. ${business.booking?.confirmation ?? 'A team member will get back to you to confirm.'}`);
      if (business.booking?.method) {
        p.push(business.booking.method);
        factsUsed.push('booking method');
      }
      break;
    }
    case 'pricing': {
      p.push('Thanks for asking about prices.');
      const prices = usePrices();
      if (prices.length) {
        p.push(prices.join(' '));
        if (services.some((s) => s.priceType === 'from')) {
          p.push('A "from" price is a starting price; the final price depends on the details and is confirmed before we start.');
        }
      } else {
        p.push(codes.has('unknown-item')
          ? "I don't see that on our current price list, so I won't guess at a price. A team member will reply with an accurate answer."
          : 'Here is our current price list:');
        if (!codes.has('unknown-item')) {
          p.push(priceSentences(business.services).map((line) => `- ${line}`).join('\n'));
          factsUsed.push('service prices');
        }
      }
      p.push(...useFaqs(1));
      if (business.booking?.method) p.push(`When you're ready to book: ${business.booking.method}`);
      break;
    }
    case 'hours_location': {
      p.push('Thanks for your message.');
      if (day) p.push(dayHoursSentence(business, day).replace(/^You mentioned [^.]+\. /, ''));
      p.push(`Our regular hours are: ${hoursSummary(business)}.`);
      if (business.hoursNote) p.push(business.hoursNote);
      factsUsed.push('opening hours');
      if (/\b(where|address|located|location|directions|park|parking)\b/.test(norm)) {
        p.push(`We're at ${business.address}.`);
        factsUsed.push('address');
      }
      p.push(...useFaqs(2));
      if (/\b(holiday|holidays|thanksgiving|christmas|new years|labor day|memorial day|fourth of july|july 4th|black friday)\b/.test(norm)) {
        p.push('Holiday hours can differ from our regular hours, so a team member will confirm them for you.');
      }
      break;
    }
    case 'complaint': {
      p.push("Thank you for telling us, and I'm sorry your experience wasn't what it should have been.");
      p.push(owner
        ? `I've passed your message to ${owner}, our owner, who will contact you directly to talk it through.`
        : "I've passed your message to the owner, who will contact you directly to talk it through.");
      if (codes.has('refund')) p.push(`I've noted your question about a refund; ${owner ?? 'the owner'} will go over that with you personally.`);
      if (codes.has('health')) p.push(INJURY_LINE);
      break;
    }
    case 'reschedule_cancel': {
      const late = /\b(running late|running behind|be late|be a few minutes late|stuck in traffic|be there in \d+)\b/.test(norm);
      if (late) {
        p.push('Thanks for the heads-up.');
        if (business.policies?.lateArrival) {
          p.push(business.policies.lateArrival);
          factsUsed.push('late-arrival policy');
        }
      } else {
        p.push('Thanks for letting us know. A team member will make the change and confirm it with you.');
        if (business.policies?.cancellation) {
          p.push(`For reference, our policy: ${business.policies.cancellation}`);
          factsUsed.push('cancellation policy');
        }
      }
      break;
    }
    case 'emergency': {
      const hazard = codes.has('safety');
      if (hazard) {
        p.push(business.emergency?.gasSafety ?? HAZARD_GENERIC);
        factsUsed.push('gas safety guidance');
      } else {
        const ruleIds = new Set(classification.signals.map((s) => s.rule));
        if (ruleIds.has('no-heat')) p.push("I'm sorry you're without heat.");
        else if (ruleIds.has('no-cooling')) p.push("I'm sorry your cooling isn't working.");
        else if (ruleIds.has('water-leak')) p.push("I'm sorry you're dealing with a leak.");
        else p.push("I'm sorry you're dealing with this.");
      }
      if (business.emergency?.offered) {
        p.push(`Please call our emergency line at ${business.emergency.phone}; it's answered ${business.emergency.available}. A phone call is much faster than email for this.`);
        const fee = business.services.find((s) => s.id === 'after-hours');
        if (fee) p.push(`Visits outside office hours have an ${lowerFirst(fee.name)} of ${formatServicePrice(fee)}; any repair is quoted on site and needs your approval first.`);
        factsUsed.push('emergency line');
        p.push('A team member will call you back as soon as possible.');
      } else {
        p.push(`If anyone is in danger, call 911. For anything else, please call us at ${business.phone} during opening hours and a team member will help.`);
      }
      break;
    }
    case 'job_application': {
      p.push(`Thanks for your interest in working at ${business.name}.`);
      if (business.hiring) {
        p.push(business.hiring);
        factsUsed.push('hiring note');
      }
      p.push("Please don't send sensitive documents, such as your Social Security number, by email.");
      break;
    }
    default: {
      if (classification.likelySpam) {
        const why = classification.signals.filter((s) => s.category === 'spam_other').map((s) => lowerFirst(s.label));
        return finish({
          business, classification, factsUsed, subject: 'No reply recommended',
          body: [
            'No reply recommended.',
            `This message matches spam or sales-pitch signals (${joinList(why)}). Check it, then archive or delete it. Don't click links in messages like this.`,
          ].join('\n\n'),
        });
      }
      p.push('Thanks for your message.');
      p.push(...useFaqs(2));
      // Prices are left out when the message is about health or safety; they would read as a sales reply.
      const sensitiveTopic = codes.has('health') || codes.has('allergy') || codes.has('safety');
      const prices = sensitiveTopic ? [] : usePrices();
      if (prices.length) p.push(prices.join(' '));
      if (codes.has('health')) p.push(INJURY_LINE);
      p.push(faqs.length || prices.length
        ? "If that doesn't answer your question, a team member will follow up."
        : 'A team member will read your message and get back to you.');
    }
  }

  if (codes.has('sensitive-data') && (classification.sensitiveData ?? []).includes('card')) p.push(CARD_LINE);

  const greeting = name ? `Hi ${name},` : 'Hi there,';
  const signOff = business.tone?.signOff ?? `The ${business.name} team`;
  const body = [greeting, ...p, signOff].join('\n\n');
  return finish({ business, classification, factsUsed, subject: SUBJECTS[classification.category], body });
}

function finish({ business, classification, factsUsed, subject, body }) {
  const allowed = allowedPriceAmounts(business);
  const invented = dollarAmountsIn(body).filter((amount) => !allowed.has(amount));
  if (invented.length) {
    // Defensive guard: drafts must never show a price the profile doesn't contain.
    throw new Error(`Draft contained prices not in the profile: ${invented.join(', ')}`);
  }
  return {
    subject,
    body: `${body}\n\n---\n${DRAFT_MARKER}`,
    status: 'draft',
    requiresApproval: true,
    needsHuman: classification.needsHuman,
    humanReasons: classification.humanReasons,
    factsUsed: [...new Set(factsUsed)],
  };
}

/**
 * Classify and draft replies for an inbox. Sorted by priority, then by time received.
 * @param {Array<{id:string, text:string, receivedAt?:string, channel?:string, from?:object}>} messages
 */
export function triageInbox(messages, business, { now } = {}) {
  const items = messages.map((inquiry) => {
    const classification = classifyInquiry(inquiry.text, { business });
    const reply = draftReply(inquiry, business, { classification, now });
    return { inquiry, classification, reply };
  });
  items.sort((a, b) => PRIORITY_ORDER.indexOf(a.classification.priority) - PRIORITY_ORDER.indexOf(b.classification.priority)
    || String(a.inquiry.receivedAt ?? '').localeCompare(String(b.inquiry.receivedAt ?? '')));
  const summary = {
    total: items.length,
    byCategory: Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, items.filter((i) => i.classification.category === c).length])),
    byPriority: Object.fromEntries(PRIORITY_ORDER.map((p) => [p, items.filter((i) => i.classification.priority === p).length])),
    needsHuman: items.filter((i) => i.classification.needsHuman).length,
  };
  return { items, summary };
}

/** Accuracy of the classifier on a labeled set: [{ text, label, businessId? }]. */
export function evaluateClassifier(labeled, businessesById = {}) {
  const rows = labeled.map((example) => {
    const business = example.businessId ? businessesById[example.businessId] : undefined;
    const predicted = classifyInquiry(example.text, { business }).category;
    return { ...example, predicted, correct: predicted === example.label };
  });
  const correct = rows.filter((r) => r.correct).length;
  const perCategory = {};
  for (const category of Object.keys(CATEGORIES)) {
    const inCat = rows.filter((r) => r.label === category);
    perCategory[category] = { total: inCat.length, correct: inCat.filter((r) => r.correct).length };
  }
  return { total: rows.length, correct, accuracy: rows.length ? correct / rows.length : 0, perCategory, misses: rows.filter((r) => !r.correct) };
}
