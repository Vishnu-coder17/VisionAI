export interface BrandMeta {
  isSchoolMode: boolean;
  publicTagline: string;
  brandSubtitle: string;
  badgeLabel: string | null;
  sidebarFooter: string | null;
  academicFooter: string | null;
  guideNavLabel: string;
  guideEyebrow: string;
  guideTitle: string;
  guideSubtitle: string;
  guideAriaLabel: string;
  guideQaTabLabel: string;
  printHeaderSubtitle: string;
  printFooterLabel: string | null;
  reportProjectTitle: string;
}

export const PUBLIC_BRAND_TITLE = "VisionAI — Verify What's Real";
export const PUBLIC_BRAND_SUBTITLE = "Verify What's Real";
export const SCHOOL_BADGE_LABEL = 'CBSE Class 11 AI Capstone Project';
export const SCHOOL_FOOTER_LABEL =
  'CBSE Class 11 AI Capstone Project · Academic Evaluation Edition';

export const OWNER_PROFILE = {
  name: 'V.Vishnupriyan',
  dob: '17/1/2011',
} as const;

/**
 * Checks whether the current URL query string enables school/capstone mode
 * via `?mode=school` (case-insensitive, surrounding whitespace ignored).
 */
export function isSchoolModeFromSearch(search: string): boolean {
  const normalized = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(normalized);
  const mode = params.get('mode');
  return mode !== null && mode.trim().toLowerCase() === 'school';
}

/**
 * Checks whether the current URL query string enables owner mode
 * via `?mode=owner` (case-insensitive, surrounding whitespace ignored).
 */
export function isOwnerModeFromSearch(search: string): boolean {
  const normalized = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(normalized);
  const mode = params.get('mode');
  return mode !== null && mode.trim().toLowerCase() === 'owner';
}

/**
 * Returns public-facing branding copy by default, or enables CBSE Class 11 AI
 * Capstone Project badges, guide wording, and academic footer in school mode.
 */
export function getBrandMeta(isSchoolMode: boolean): BrandMeta {
  if (isSchoolMode) {
    return {
      isSchoolMode: true,
      publicTagline: PUBLIC_BRAND_TITLE,
      brandSubtitle: PUBLIC_BRAND_SUBTITLE,
      badgeLabel: SCHOOL_BADGE_LABEL,
      sidebarFooter: SCHOOL_BADGE_LABEL,
      academicFooter: SCHOOL_FOOTER_LABEL,
      guideNavLabel: 'Viva Guide',
      guideEyebrow: 'CBSE Class 11 AI Capstone Project Documentation',
      guideTitle: 'How VisionAI Works — Viva Guide',
      guideSubtitle: 'Clear architecture notes and viva answers for presenting VisionAI.',
      guideAriaLabel: 'Viva guide sections',
      guideQaTabLabel: 'Viva Q&A',
      printHeaderSubtitle: `${SCHOOL_BADGE_LABEL} · Academic Evaluation Report`,
      printFooterLabel: SCHOOL_FOOTER_LABEL,
      reportProjectTitle: `VisionAI — ${SCHOOL_BADGE_LABEL}`,
    };
  }

  return {
    isSchoolMode: false,
    publicTagline: PUBLIC_BRAND_TITLE,
    brandSubtitle: PUBLIC_BRAND_SUBTITLE,
    badgeLabel: null,
    sidebarFooter: null,
    academicFooter: null,
    guideNavLabel: 'How It Works',
    guideEyebrow: 'Architecture & Methodology',
    guideTitle: 'How VisionAI Works',
    guideSubtitle: 'Transparent overview of how VisionAI inspects media and estimates likelihood.',
    guideAriaLabel: 'Guide sections',
    guideQaTabLabel: 'FAQ',
    printHeaderSubtitle: PUBLIC_BRAND_TITLE,
    printFooterLabel: null,
    reportProjectTitle: PUBLIC_BRAND_TITLE,
  };
}
