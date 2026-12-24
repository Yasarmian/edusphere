# Website CMS guide

Everything on the public website comes from the database and is edited in the dashboard under
**Website**. You need the *Website Manager* role, or any role with `website` permissions.

## Publishing states

| State | Meaning |
|---|---|
| Draft | Not visible on the website |
| Scheduled | Becomes visible automatically at the chosen date and time (Pakistan time) |
| Published | Visible now |
| Archived | Hidden, but kept |

Use **Preview** to see a draft through a private, time-limited link. Each save of a page keeps the
previous version under **History**, where *Restore* brings it back. The current version is saved to
History first, so a restore can be undone.

## Pages and the page builder

**Website → Pages** lists all pages. *System* pages, such as Home, have a fixed address.

1. Open a page. Sections are listed in display order. **Drag** the handle (⋮⋮) to reorder them.
   You can also focus the handle and use the keyboard arrows.
2. Click a section to edit it. Each section has **English** and **اردو** tabs. Leave the Urdu tab
   empty to show the English text to Urdu visitors.
3. Use the switch to hide a section without deleting it.
4. *Add section* offers these types:
   - Banner, Rich text, Image with text, Message (principal or chairman), Feature cards, Call to action, FAQ, Download links, Video, Contact form
   - Sections that fill themselves from live data: Statistics, Programs, Faculty, Latest news, Upcoming events, Gallery, Testimonials, Achievements, Facilities, Map & campuses
5. Under **Page settings**, set the title, URL path, SEO title (up to 70 characters), SEO description
   (up to 170) and social-sharing image.
6. **Save** stores a new version. **Publish…** publishes it now, schedules it, unpublishes it or archives it.

Links must start with `/` (a page on this site), `https://`, `mailto:` or `tel:`. Anything else is
removed for security.

## Menus

**Website → Menus** has three menus: Header, Footer and Top bar.

- Drag links to reorder them, and add sub-links under a header link to make a dropdown.
- Each link has an English and an Urdu label, a URL, an *open in new tab* switch and a *shown* switch.
- Press **Save menu**.

## Media library

**Website → Media library** holds public images and PDFs.

- *Upload* lets you crop an image before saving it.
- Click a file to copy its link, edit its **alt text** (important for accessibility and search
  engines) or delete it. A deleted file shows as a broken image wherever it was used.

## Content types

These have their own lists under Website, all with search, scheduling and Urdu fields:

- Hero slider, News, Events, Announcements (the scrolling ticker, with an *emergency* option),
  Galleries and gallery items, Achievements, Testimonials, Facilities, Downloads, Careers, Societies,
  FAQs
- **SEO** overrides per URL, **Translations** for interface text, **Contact messages** (from the
  website form) and **Subscribers** (newsletter)

Admission cycles, the fee structure, results lookup, the academic calendar and the faculty list on the
website come straight from the academic and finance modules. You don't need to enter them twice.

## Branding & settings

**Website → Branding & settings** holds:

- the site name and tagline (English and Urdu), logo and favicon
- colours and fonts, with a live preview
- contact details, WhatsApp number and Google Maps embed link
- social links and footer text
- homepage **statistics**: automatic counts from the database, or manual numbers such as years of excellence
- the *admissions open* banner, the prospectus PDF, and default SEO

Changes reach the website within about 15 seconds.
