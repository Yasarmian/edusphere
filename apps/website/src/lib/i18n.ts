import type { Locale } from './api';

/** Interface strings. Page content itself is bilingual in the CMS (fields ending in "Ur"). */
const dict = {
  en: {
    applyOnline: 'Apply Online', admissionsOpen: 'Admissions Open', readMore: 'Read more', viewAll: 'View all', home: 'Home', latestNews: 'Latest News',
    upcomingEvents: 'Upcoming Events', contactUs: 'Contact Us', quickLinks: 'Quick Links', followUs: 'Follow Us', subscribe: 'Subscribe', newsletter: 'Newsletter',
    newsletterText: 'Get admissions, events and news in your inbox.', email: 'Email address', downloadProspectus: 'Download Prospectus', backToTop: 'Back to top',
    allRights: 'All rights reserved.', search: 'Search', noItems: 'Nothing to show yet.', faculty: 'Faculty', programs: 'Programs', duration: 'Duration', years: 'years',
    submit: 'Submit', sending: 'Sending…', sent: 'Thank you! Your message has been received.', name: 'Name', phone: 'Phone', subject: 'Subject', message: 'Message',
    language: 'اردو', venue: 'Venue', date: 'Date', loginPortals: 'Portals', studentLogin: 'Student Login', parentLogin: 'Parent Login', staffLogin: 'Staff Login',
  },
  ur: {
    applyOnline: 'آن لائن درخواست', admissionsOpen: 'داخلے جاری ہیں', readMore: 'مزید پڑھیں', viewAll: 'سب دیکھیں', home: 'ہوم', latestNews: 'تازہ خبریں',
    upcomingEvents: 'آنے والی تقریبات', contactUs: 'رابطہ کریں', quickLinks: 'اہم روابط', followUs: 'ہمیں فالو کریں', subscribe: 'سبسکرائب', newsletter: 'نیوز لیٹر',
    newsletterText: 'داخلوں، تقریبات اور خبروں کی معلومات حاصل کریں۔', email: 'ای میل', downloadProspectus: 'پراسپیکٹس ڈاؤن لوڈ کریں', backToTop: 'اوپر جائیں',
    allRights: 'جملہ حقوق محفوظ ہیں۔', search: 'تلاش', noItems: 'ابھی کچھ موجود نہیں۔', faculty: 'اساتذہ', programs: 'پروگرامز', duration: 'دورانیہ', years: 'سال',
    submit: 'جمع کریں', sending: 'بھیجا جا رہا ہے…', sent: 'شکریہ! آپ کا پیغام موصول ہو گیا ہے۔', name: 'نام', phone: 'فون', subject: 'موضوع', message: 'پیغام',
    language: 'English', venue: 'مقام', date: 'تاریخ', loginPortals: 'پورٹلز', studentLogin: 'طالب علم لاگ ان', parentLogin: 'والدین لاگ ان', staffLogin: 'اسٹاف لاگ ان',
  },
} as const;

export type Dict = (typeof dict)['en'];
export function t(locale: Locale): Dict {
  return dict[locale] as Dict;
}
