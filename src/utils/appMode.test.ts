import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getBrandMeta,
  isOwnerModeFromSearch,
  isSchoolModeFromSearch,
  OWNER_PROFILE,
  PUBLIC_BRAND_TITLE,
  SCHOOL_BADGE_LABEL,
} from './appMode.ts';

test('isSchoolModeFromSearch defaults to false for empty or unrelated queries', () => {
  assert.equal(isSchoolModeFromSearch(''), false);
  assert.equal(isSchoolModeFromSearch('?'), false);
  assert.equal(isSchoolModeFromSearch('?mode=public'), false);
  assert.equal(isSchoolModeFromSearch('?mode=demo&tab=samples'), false);
  assert.equal(isSchoolModeFromSearch('?school=true'), false);
});

test('isSchoolModeFromSearch returns true only when mode=school (case-insensitive)', () => {
  assert.equal(isSchoolModeFromSearch('?mode=school'), true);
  assert.equal(isSchoolModeFromSearch('mode=school'), true);
  assert.equal(isSchoolModeFromSearch('?foo=bar&mode=school&baz=1'), true);
  assert.equal(isSchoolModeFromSearch('?mode=SCHOOL'), true);
  assert.equal(isSchoolModeFromSearch('?mode=%20school%20'), true);
});

test('getBrandMeta hides all CBSE/school/viva strings in default public mode', () => {
  const brand = getBrandMeta(false);
  assert.equal(brand.isSchoolMode, false);
  assert.equal(brand.publicTagline, PUBLIC_BRAND_TITLE);
  assert.equal(brand.badgeLabel, null);
  assert.equal(brand.sidebarFooter, null);
  assert.equal(brand.academicFooter, null);
  assert.equal(brand.printFooterLabel, null);

  const allStrings = Object.values(brand).filter(
    (value): value is string => typeof value === 'string'
  );
  for (const text of allStrings) {
    assert.doesNotMatch(text, /cbse|capstone|class 11|school|viva/i);
  }
});

test('getBrandMeta reveals badge, academic footer, and viva guide labels in school mode', () => {
  const brand = getBrandMeta(true);
  assert.equal(brand.isSchoolMode, true);
  assert.equal(brand.badgeLabel, SCHOOL_BADGE_LABEL);
  assert.equal(brand.sidebarFooter, SCHOOL_BADGE_LABEL);
  assert.ok(brand.academicFooter && brand.academicFooter.includes('CBSE Class 11 AI Capstone Project'));
  assert.equal(brand.guideNavLabel, 'Viva Guide');
  assert.equal(brand.guideQaTabLabel, 'Viva Q&A');
  assert.ok(brand.printHeaderSubtitle.includes('CBSE Class 11 AI Capstone Project'));
  assert.ok(brand.printFooterLabel?.includes('CBSE Class 11 AI Capstone Project'));
});

test('isOwnerModeFromSearch returns true only when mode=owner (case-insensitive)', () => {
  assert.equal(isOwnerModeFromSearch(''), false);
  assert.equal(isOwnerModeFromSearch('?mode=school'), false);
  assert.equal(isOwnerModeFromSearch('?owner=true'), false);
  assert.equal(isOwnerModeFromSearch('?mode=owner'), true);
  assert.equal(isOwnerModeFromSearch('mode=owner'), true);
  assert.equal(isOwnerModeFromSearch('?foo=1&mode=OWNER'), true);
  assert.equal(isOwnerModeFromSearch('?mode=%20owner%20'), true);
});

test('OWNER_PROFILE stores the exact owner name and DOB', () => {
  assert.equal(OWNER_PROFILE.name, 'V.Vishnupriyan');
  assert.equal(OWNER_PROFILE.dob, '17/1/2011');
});

