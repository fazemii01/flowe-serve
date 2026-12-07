export interface InvitationCoupleContent {
  coverPhoto?: string;
  groomFather?: string;
  groomMother?: string;
  groomChildOrder?: string;
  groomInstagram?: string;
  groomPhoto?: string;
  groomOrigin?: string;
  groomBio?: string;
  brideFather?: string;
  brideMother?: string;
  brideChildOrder?: string;
  brideInstagram?: string;
  bridePhoto?: string;
  brideOrigin?: string;
  brideBio?: string;
}

export interface InvitationEventDetails {
  date?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  address?: string;
  mapsUrl?: string;
  dressCode?: string;
}

export interface InvitationEventsContent {
  akad?: InvitationEventDetails;
  resepsi?: InvitationEventDetails;
}

export interface InvitationStoryItem {
  id: string;
  phaseLabel: string;
  title: string;
  description: string;
  photo?: string;
  note?: string;
}

export interface InvitationQuoteItem {
  text: string;
  source: string;
}

export interface InvitationGalleryItem {
  url: string;
  caption: string;
  location?: string;
}

export interface InvitationGiftBank {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}

export interface InvitationGiftAddress {
  label?: string;
  address?: string;
  phone?: string;
}

export interface InvitationGiftsContent {
  intro?: string;
  banks?: InvitationGiftBank[];
  address?: InvitationGiftAddress;
  qrisUrl?: string;
}

export interface InvitationFeaturesContent {
  music?: boolean;
  particles?: boolean;
  threeD?: boolean;
  countdown?: boolean;
  gallery?: boolean;
  gifts?: boolean;
  rsvp?: boolean;
  guestBook?: boolean;
}

export type ShareMessagePreset = 'formal' | 'casual' | 'islami' | 'custom';

export interface InvitationShareMessageContent {
  preset?: ShareMessagePreset;
  template?: string;
}

export interface InvitationSecurityContent {
  deviceLockEnabled?: boolean;
  requireGuestCode?: boolean;
  lockNotice?: string;
}

export interface InvitationCheckinContent {
  enabled?: boolean;
  woPin?: string;
}

export type LiveStreamPlatform = 'youtube' | 'instagram' | 'zoom';

export interface InvitationLiveStreamContent {
  enabled?: boolean;
  platform?: LiveStreamPlatform;
  url?: string;
  timeLabel?: string;
  note?: string;
}

export interface InvitationBrandingContent {
  hidePoweredBy?: boolean;
  customFooterCredit?: string;
}

export interface InvitationContent {
  couple?: InvitationCoupleContent;
  events?: InvitationEventsContent;
  story?: InvitationStoryItem[];
  quotes?: InvitationQuoteItem[];
  gallery?: InvitationGalleryItem[];
  gifts?: InvitationGiftsContent;
  features?: InvitationFeaturesContent;
  shareMessage?: InvitationShareMessageContent;
  security?: InvitationSecurityContent;
  checkin?: InvitationCheckinContent;
  liveStream?: InvitationLiveStreamContent;
  branding?: InvitationBrandingContent;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown, maxLen = 500): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function cleanUrl(value: unknown, maxLen = 1000): string | undefined {
  const raw = cleanText(value, maxLen);
  if (!raw) return undefined;
  if (raw.startsWith('/')) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return raw;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function cleanBool(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function sanitizeEvent(raw: unknown): InvitationEventDetails | undefined {
  if (!isRecord(raw)) return undefined;
  const event: InvitationEventDetails = {
    date: cleanText(raw.date, 40),
    startTime: cleanText(raw.startTime, 40),
    endTime: cleanText(raw.endTime, 40),
    venue: cleanText(raw.venue, 160),
    address: cleanText(raw.address, 400),
    mapsUrl: cleanUrl(raw.mapsUrl),
    dressCode: cleanText(raw.dressCode, 140),
  };
  return Object.values(event).some((v) => v !== undefined) ? event : undefined;
}

/**
 * Sanitizes untrusted client JSON into a bounded, safe InvitationContent structure.
 */
export function sanitizeInvitationContent(raw: unknown): InvitationContent {
  if (!isRecord(raw)) return {};

  const result: InvitationContent = {};

  if (isRecord(raw.couple)) {
    const couple: InvitationCoupleContent = {
      coverPhoto: cleanUrl(raw.couple.coverPhoto),
      groomFather: cleanText(raw.couple.groomFather, 140),
      groomMother: cleanText(raw.couple.groomMother, 140),
      groomChildOrder: cleanText(raw.couple.groomChildOrder, 80),
      groomInstagram: cleanText(raw.couple.groomInstagram, 80),
      groomPhoto: cleanUrl(raw.couple.groomPhoto),
      groomOrigin: cleanText(raw.couple.groomOrigin, 100),
      groomBio: cleanText(raw.couple.groomBio, 400),
      brideFather: cleanText(raw.couple.brideFather, 140),
      brideMother: cleanText(raw.couple.brideMother, 140),
      brideChildOrder: cleanText(raw.couple.brideChildOrder, 80),
      brideInstagram: cleanText(raw.couple.brideInstagram, 80),
      bridePhoto: cleanUrl(raw.couple.bridePhoto),
      brideOrigin: cleanText(raw.couple.brideOrigin, 100),
      brideBio: cleanText(raw.couple.brideBio, 400),
    };
    if (Object.values(couple).some((v) => v !== undefined)) {
      result.couple = couple;
    }
  }

  if (isRecord(raw.events)) {
    const akad = sanitizeEvent(raw.events.akad);
    const resepsi = sanitizeEvent(raw.events.resepsi);
    if (akad || resepsi) {
      result.events = { akad, resepsi };
    }
  }

  if (Array.isArray(raw.story)) {
    const story: InvitationStoryItem[] = [];
    for (const [idx, item] of raw.story.slice(0, 8).entries()) {
      if (!isRecord(item)) continue;
      const title = cleanText(item.title, 160) ?? '';
      const description = cleanText(item.description, 800) ?? '';
      const phaseLabel = cleanText(item.phaseLabel, 80) ?? '';
      if (!title && !description && !phaseLabel) continue;
      story.push({
        id: cleanText(item.id, 60) ?? `story-${idx + 1}`,
        phaseLabel,
        title,
        description,
        photo: cleanUrl(item.photo),
        note: cleanText(item.note, 160),
      });
    }
    result.story = story;
  }

  if (Array.isArray(raw.quotes)) {
    const quotes: InvitationQuoteItem[] = [];
    for (const item of raw.quotes.slice(0, 5)) {
      if (!isRecord(item)) continue;
      const text = cleanText(item.text, 800) ?? '';
      const source = cleanText(item.source, 140) ?? '';
      if (!text && !source) continue;
      quotes.push({ text, source });
    }
    result.quotes = quotes;
  }

  if (Array.isArray(raw.gallery)) {
    const gallery: InvitationGalleryItem[] = [];
    for (const item of raw.gallery.slice(0, 12)) {
      if (!isRecord(item)) continue;
      const url = cleanUrl(item.url);
      if (!url) continue;
      gallery.push({
        url,
        caption: cleanText(item.caption, 200) ?? '',
        location: cleanText(item.location, 100),
      });
    }
    result.gallery = gallery;
  }

  if (isRecord(raw.gifts)) {
    const banks: InvitationGiftBank[] = [];
    if (Array.isArray(raw.gifts.banks)) {
      for (const item of raw.gifts.banks.slice(0, 6)) {
        if (!isRecord(item)) continue;
        const bankName = cleanText(item.bankName, 120) ?? '';
        const accountNumber = cleanText(item.accountNumber, 80) ?? '';
        const accountHolder = cleanText(item.accountHolder, 140) ?? '';
        if (!bankName && !accountNumber && !accountHolder) continue;
        banks.push({ bankName, accountNumber, accountHolder });
      }
    }

    let address: InvitationGiftAddress | undefined;
    if (isRecord(raw.gifts.address)) {
      const candidate: InvitationGiftAddress = {
        label: cleanText(raw.gifts.address.label, 80),
        address: cleanText(raw.gifts.address.address, 400),
        phone: cleanText(raw.gifts.address.phone, 40),
      };
      if (Object.values(candidate).some((v) => v !== undefined)) {
        address = candidate;
      }
    }

    const intro = cleanText(raw.gifts.intro, 400);
    const qrisUrl = cleanUrl(raw.gifts.qrisUrl);
    if (
      intro !== undefined ||
      qrisUrl !== undefined ||
      address !== undefined ||
      Array.isArray(raw.gifts.banks)
    ) {
      result.gifts = {
        intro,
        banks: Array.isArray(raw.gifts.banks) ? banks : undefined,
        address,
        qrisUrl,
      };
    }
  }

  if (isRecord(raw.features)) {
    const features: InvitationFeaturesContent = {
      music: cleanBool(raw.features.music),
      particles: cleanBool(raw.features.particles),
      threeD: cleanBool(raw.features.threeD),
      countdown: cleanBool(raw.features.countdown),
      gallery: cleanBool(raw.features.gallery),
      gifts: cleanBool(raw.features.gifts),
      rsvp: cleanBool(raw.features.rsvp),
      guestBook: cleanBool(raw.features.guestBook),
    };
    if (Object.values(features).some((v) => v !== undefined)) {
      result.features = features;
    }
  }

  if (isRecord(raw.shareMessage)) {
    const rawPreset =
      typeof raw.shareMessage.preset === 'string'
        ? raw.shareMessage.preset.trim()
        : '';
    const preset: ShareMessagePreset | undefined =
      rawPreset === 'formal' ||
      rawPreset === 'casual' ||
      rawPreset === 'islami' ||
      rawPreset === 'custom'
        ? rawPreset
        : undefined;
    const template = cleanText(raw.shareMessage.template, 1500);
    if (preset !== undefined || template !== undefined) {
      result.shareMessage = { preset, template };
    }
  }

  if (isRecord(raw.security)) {
    const security: InvitationSecurityContent = {
      deviceLockEnabled: cleanBool(raw.security.deviceLockEnabled),
      requireGuestCode: cleanBool(raw.security.requireGuestCode),
      lockNotice: cleanText(raw.security.lockNotice, 400),
    };
    if (Object.values(security).some((v) => v !== undefined)) {
      result.security = security;
    }
  }

  if (isRecord(raw.checkin)) {
    const rawPin = cleanText(raw.checkin.woPin, 12);
    const checkin: InvitationCheckinContent = {
      enabled: cleanBool(raw.checkin.enabled),
      woPin: rawPin ? rawPin.replace(/\s+/g, '') : undefined,
    };
    if (Object.values(checkin).some((v) => v !== undefined)) {
      result.checkin = checkin;
    }
  }

  if (isRecord(raw.liveStream)) {
    const rawPlatform =
      typeof raw.liveStream.platform === 'string'
        ? raw.liveStream.platform.trim()
        : '';
    const platform: LiveStreamPlatform | undefined =
      rawPlatform === 'youtube' ||
      rawPlatform === 'instagram' ||
      rawPlatform === 'zoom'
        ? rawPlatform
        : undefined;
    const liveStream: InvitationLiveStreamContent = {
      enabled: cleanBool(raw.liveStream.enabled),
      platform,
      url: cleanUrl(raw.liveStream.url),
      timeLabel: cleanText(raw.liveStream.timeLabel, 120),
      note: cleanText(raw.liveStream.note, 300),
    };
    if (Object.values(liveStream).some((v) => v !== undefined)) {
      result.liveStream = liveStream;
    }
  }

  if (isRecord(raw.branding)) {
    const branding: InvitationBrandingContent = {
      hidePoweredBy: cleanBool(raw.branding.hidePoweredBy),
      customFooterCredit: cleanText(raw.branding.customFooterCredit, 140),
    };
    if (Object.values(branding).some((v) => v !== undefined)) {
      result.branding = branding;
    }
  }

  return result;
}
