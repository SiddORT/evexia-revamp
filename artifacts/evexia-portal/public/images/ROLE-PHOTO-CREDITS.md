# Role entry photographs

## Current faceless professional photographs

All three selection cards and their matching login panels use these photographs.
The separate live Doctor sign-in now reads its image and crop from the shared
role configuration. The user explicitly approved adding this decorative panel,
with its existing form, wording and authentication unchanged.
The user explicitly approved the proposed neutral indoor
MR photograph instead of a clinic-corridor setting. People illustrate roles,
not EVEXIA employees, endorsements, or affiliations. The MR source does not
identify the subject as a medical representative or the location as a clinic.

Source pages and the linked [Pexels License](https://www.pexels.com/license/)
were reviewed on 2026-12-01. The license permits free website/app use and
modification without required attribution. Do not imply endorsement, portray
identifiable people offensively, sell unaltered copies, redistribute as stock
or wallpaper, or use photographs as a trademark.

| Local file | Photographer and source | Composition |
| --- | --- | --- |
| `admin-professional.webp` | Sora Shimazaki — [Crop faceless businessman typing on laptop in office](https://www.pexels.com/photo/5668793/) | Formal jacket, shirt and tie, hands typing at a laptop. The source is already below-neck, without a face. |
| `mr-professional.webp` | cottonbro studio — [Man in White Dress Shirt Holding White Tablet Computer](https://www.pexels.com/photo/5083015/) | White collared shirt, dark trousers and tablet in a neutral indoor setting; the upper 25% of the source was removed permanently to exclude the entire face, not blurred or hidden only by CSS. |
| `immuno-doctor.webp` | Tima Miroshnichenko — [Doctor holding an Ipad](https://www.pexels.com/photo/5452300/) | Below-neck white coat, stethoscope, pen and tablet; a second person's hands and device in the foreground, with no faces. Clearly clinical workwear, not a laboratory scene. |

Downloaded from the following licensed image endpoints as sRGB JPEGs at width
1800, quality 90; encoded locally as metadata-stripped WebP, quality 82:

- Admin: <https://images.pexels.com/photos/5668793/pexels-photo-5668793.jpeg?auto=compress&cs=tinysrgb&w=1800&q=90>
- MR: <https://images.pexels.com/photos/5083015/pexels-photo-5083015.jpeg?auto=compress&cs=tinysrgb&w=1800&q=90>
- IMMUNO: <https://images.pexels.com/photos/5452300/pexels-photo-5452300.jpeg?auto=compress&cs=tinysrgb&w=1800&q=90>

Admin is 1200 × 1800 (approximately 246 KiB); MR is 1800 × 2025 (approximately 73 KiB);
IMMUNO is 1600 × 1067 (approximately 52 KiB). No artificial face blurring,
tint, image-wide gradient, or color wash was added. Natural lighting is retained.

| Role | Card object position | Login object position | Framing intent |
| --- | --- | --- | --- |
| Admin | `45% 32%` | `42% 35%` | Keep formal attire, typing hands and laptop together; avoid favoring only the desk accessories. |
| MR | `50% 40%` | `50% 45%` | Center the tablet and working hands; retain the white shirt and trouser waist in tall panels. |
| IMMUNO | `50% 42%` | `53% 45%` | Keep the stethoscope, white coat, hands and tablet visible. |

The downloaded photographs and final face-free crops were visually inspected,
including screens, window surfaces, papers and reflections: the final assets
contain no faces, patient information, readable personal names or third-party
hospital branding. Only the MR source contains a face, entirely excluded from
the locally served crop. Card and login
components retain their existing application-base-path resolution, decorative
empty alt text, navigation, text, themes and authentication behavior.

No preview process was running when this work began; one was already running
when work resumed after MR approval. No workflow was started or restarted by
this task. No builds, regression/release checks or authentication tests were run.
Local assets and crop simulations were inspected, then the existing preview's
three selection cards and Admin/MR login panels were visually reviewed at
1440px and 390px widths. The separate Doctor sign-in's approved photo panel
was also visually reviewed at these widths; authentication was not exercised.

## Historical portal-selection card photographs

The three `*-role.jpg` files remain unchanged as historical assets, but are no
longer selected for portal cards or login panels. Their provenance is retained
below. These are illustrative stock photographs, not photographs of EVEXIA personnel,
and do not indicate endorsement by the subjects or photographers. The MR image
represents professional field-facing work; the source does not identify the
subject as a medical representative. No nationality is inferred from appearance:
the Indian context below comes from each source's published location/description.

### Card sources and credits

| Local file | Photographer / source title | Source-documented Indian context |
| --- | --- | --- |
| `admin-role.jpg` | RDNE Stock project — [Woman Wearing a Blazer Holding White Printer Paper](https://www.pexels.com/photo/woman-wearing-a-blazer-holding-white-printer-paper-7580637/) | Source description: “Indian professionals in a modern office setting during a business meeting with city views.” This is source-described Indian context, not an independently verified nationality or office location. |
| `mr-role.jpg` | Beard Kid — [A Businessman in an Elegant Suit](https://www.pexels.com/photo/a-businessman-in-an-elegant-suit-16749987/) | Source location: “KL, India”; description: “Businessman adjusting his suit indoors, exuding confidence and professionalism in KL, India.” |
| `doctor-role.jpg` | Dr. Haror's Wellness — [Professional Female Doctor Portrait in Clinic](https://www.pexels.com/photo/professional-female-doctor-portrait-in-clinic-32428850/) | Source location: “Delhi, Delhi, India”; description: “Confident female doctor posing in a modern clinic corridor, symbolizing healthcare and professionalism.” |

### Card usage rights

Each source page links its “Free” license to the
[Pexels License](https://www.pexels.com/license/), reviewed with the source pages
on 2026-11-03. It permits free website/app use and modification. Attribution is
not required; the credits above are retained voluntarily for provenance.

License restrictions still apply: do not imply endorsement, portray identifiable
people offensively or in a bad light, sell unaltered copies, redistribute as stock
or wallpaper, or incorporate the photographs into a trademark/business mark.
These photographs are decorative role-entry illustrations only, not staff
identification, testimonials, or claims of clinical affiliation.

### Card preparation and presentation

Downloaded from the source image URLs below as compressed sRGB JPEGs at quality
80, with the original composition retained and no added tint, gradient or wash:

- Admin: <https://images.pexels.com/photos/7580637/pexels-photo-7580637.jpeg?auto=compress&cs=tinysrgb&w=1440&q=80>
- MR: <https://images.pexels.com/photos/16749987/pexels-photo-16749987.jpeg?auto=compress&cs=tinysrgb&w=1440&q=80>
- Doctor: <https://images.pexels.com/photos/32428850/pexels-photo-32428850.jpeg?auto=compress&cs=tinysrgb&w=1080&q=80>

Previously, portal cards used these `image` paths and portrait-specific
`imagePosition` settings. The current shared face-free photographs and separate
card/login crop settings are documented below.

The replacement Admin photograph and its linked Free/Pexels License were reviewed
on 2026-11-03. It was served locally at the same shared path; the former Admin-only
`35% 20%` object position favored the foreground professional holding documents
in narrower crops. No image-wide gradient or color wash was added, and existing
presentation styles were left unchanged.

## Historical object-only portal-card and login-panel photographs

These previously approved local photographs were shared by the Admin, MR and Doctor
(the current IMMUNO PORTAL) portal-selection cards and matching login panels.
The explicit portal-card request supersedes the earlier login-only restriction.
The objects and environments are illustrative, not claims about EVEXIA premises,
equipment, staff belongings, clinical procedures or affiliation.

### Shared sources and credits

Source pages and their linked Free/Pexels License were reviewed on 2026-12-01.

| Local file | Photographer / source title | Login composition and object position |
| --- | --- | --- |
| `admin-login-workspace.webp` | cottonbro studio — [Black and Gray Office Chair Beside the Table](https://www.pexels.com/photo/black-and-gray-office-chair-beside-the-table-5483245/) | Orderly empty office desks and chairs; `55% 40%` keeps the central workstation in narrow panels. Naturally dark dividers support white foreground copy. |
| `mr-login-essentials.webp` | Lum3n — [Smartphone Displaying Black Screen on Notebook Beside Pen and Sunglasses](https://www.pexels.com/photo/smartphone-displaying-black-screen-on-notebook-beside-pen-and-sunglasses-293229/) | Field-work essentials: notebook, pen, phone and leather satchel; `48% 65%` favors the notebook and pen with darker fabric below. |
| `immuno-login-glassware.webp` | olia danilevich — [Close Up Shot of Flasks](https://www.pexels.com/photo/close-up-shot-of-flasks-8544939/) | Laboratory glassware against a naturally dark background; `62% 35%` retains the front beaker and rear bottle in narrow panels. |

### Shared usage rights

Each source page identifies its image as Free under the
[Pexels License](https://www.pexels.com/license/). It permits free website/app use
and modification without required attribution; these voluntary credits retain
provenance. The restrictions described above also apply to these replacements:
no implied endorsement, unaltered resale, stock/wallpaper redistribution or
trademark use. These images are decorative illustrations only.

### Shared preparation and source-only inspection

Downloaded as compressed sRGB JPEGs at width 1600 and quality 85:

- Admin: <https://images.pexels.com/photos/5483245/pexels-photo-5483245.jpeg?auto=compress&cs=tinysrgb&w=1600&q=85>
- MR: <https://images.pexels.com/photos/293229/pexels-photo-293229.jpeg?auto=compress&cs=tinysrgb&w=1600&q=85>
- IMMUNO: <https://images.pexels.com/photos/8544939/pexels-photo-8544939.jpeg?auto=compress&cs=tinysrgb&w=1600&q=85>

Locally encoded as metadata-stripped WebP at quality 80, retaining the full
1600 × 1067 composition (approximately 41 KiB Admin, 124 KiB MR, 22 KiB IMMUNO).
No tint, full-image gradient or color wash was added. Existing styles, themes,
branding, copy and authentication remain unchanged. Both entry components use
application-base-path image URLs and decorative empty alternative text because
the role titles and links already convey the functional meaning.

### Portal-card crops

Cards reuse the exact local WebP files above, without re-encoding or downloading
new assets. Card `imagePosition` settings remain independent from the unchanged
login `loginImagePosition` settings:

| Portal card | Card object position | Composition intent |
| --- | --- | --- |
| Admin | `55% 40%` | Favor the central workstation and repeating office desks. |
| MR | `48% 40%` | Favor the phone, notebook and pen rather than the lower satchel strap. |
| IMMUNO PORTAL | `55% 60%` | Favor the central glassware and lower vessels in wider card crops. |

These positions were selected from the local compositions and existing card
dimensions in source, not from rendered cards. Card text, links, layout,
branding and themes are unchanged; login images and crop settings are unchanged.

The downloaded photographs and final local WebP files were visually inspected,
including the office windows, phone screen, sunglasses, pen and glassware
reflections. No visible people, faces, posters or incidental portraits were
found. The role-specific crop settings were chosen from the image compositions
and existing panel styles, not from a running application.

Review was limited to source files, downloaded/final assets and the diff. No builds,
tests, regression/release checks, validation wrappers, service restarts or
browser/runtime verification were performed. Responsive crop and overlay
readability at runtime remain unverified.
