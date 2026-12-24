# irmllc.co

The IRM LLC website: a fast static site in nine languages, built with Python and hosted on Cloudflare Pages.

## Build

```bash
pip install -r requirements.txt && python build.py
```

The finished site is written to `dist/`. This is the same command Cloudflare Pages runs (output directory: `dist`).
`main` is the live site; every other branch gets its own preview address.

Check the result before you publish. This finds broken links, wrong numbers of headings, missing picture texts, overlong titles and wording that must not appear:

```bash
python tools/check_site.py
```

## Where to edit what

| To change | Edit |
|---|---|
| Email, phone, WhatsApp, LinkedIn, addresses, main menu | `src/data/site.yaml` (empty fields stay hidden) |
| Text of a page | `src/content/en/…`, one Markdown file per page |
| An application (what we supply, what we buy) | `src/content/en/applications/`, one file per application; `make` is the box for buyers, `left` the box for sellers |
| Names and one-line summaries of the applications in other languages | `src/content/<language>/applications/index.md`, one line per application |
| Material buttons and the "By form" list on the Applications page | `src/data/applications.yaml` |
| Translations of a page | `src/content/<language>/…`, same file name |
| Buttons, form and other short interface texts | `src/data/i18n/<language>.yaml` |
| Polymer and fiber values, with their sources | `src/data/materials.yaml` |
| The polymer explorer on the home page | `src/data/polymers.yaml` |
| Questions and answers | `src/data/faq.yaml` (English), `src/content/<language>/faq.md` |
| Plants and offices | `src/data/network.yaml` |
| Photos and captions | `src/data/photos.yaml`, files in `src/static/img/photos/` |
| Old or short addresses that should lead somewhere | `src/data/redirects.yaml` |
| Colors, fonts, spacing | `src/static/css/site.css` (the colors are listed at the top) |

A page that has no translation is linked in English, so new pages can start in English only.

To add an application, copy one of the files in `src/content/en/applications/`, change its text, `group` and `order`, and add its line to the eight other `applications/index.md` files. The index, the home page, the menu of its group and the "Used in" links on the material pages update themselves: a material page lists every application whose `fit` table links to it.

## Material values

Every number in `materials.yaml` needs a link to the datasheet it came from. If a datasheet does not state a value, leave it out: the site shows a dash. When a number changes, change it in `materials.yaml` first and then in the page text and `polymers.yaml`.

## Photo inquiry form

The form posts to `functions/api/inquiry.js`, which delivers inquiries by email, as a Zoho CRM lead, or both.
It needs at least one of these in Cloudflare Pages, under Settings → Variables and Secrets, for Production and for Preview:

| Channel | Variables |
|---|---|
| Email through [Resend](https://resend.com) | `RESEND_API_KEY`; optional `INQUIRY_TO`, `INQUIRY_FROM`. The sender's domain must be verified at Resend. |
| Zoho CRM | `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`; optional `ZOHO_ACCOUNTS_URL`, `ZOHO_API_URL`, `ZOHO_LEAD_SOURCE`, `ZOHO_OWNER_ID` |
| Spam check (optional) | `TURNSTILE_SECRET`, plus `turnstile_site_key` in `site.yaml` |

Until one channel is set up, the page tells visitors to send the inquiry from their own email program, with the text filled in.
