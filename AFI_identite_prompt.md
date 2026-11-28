# Prompt: apply the AFI identity to a RAG chatbot

Copy everything below the line into Claude Code in the other project.
Also copy these files from the Dalila repo into the new project (for example into `assets/`):
- `assets/Charte Graphique AFI.pdf`: the official brand guide (source of truth)
- `assets/LOGO AFI.pdf`: the official logo, vector
- `assets/dalila-mascot.png`: optional, only if this chatbot is also "Dalila"

---

You are working on a RAG chatbot that must carry the visual and verbal identity of the **AFI, Agence
Foncière Industrielle** (Tunisia). Apply the identity below to the whole interface (header, chat window,
buttons, links, loading states, empty states, error messages, favicon) and to the assistant's tone.
The official brand guide is `assets/Charte Graphique AFI.pdf`, and the logo is `assets/LOGO AFI.pdf`.
Read the brand guide before designing. Where this prompt and the PDF differ, the PDF wins.

## 1. Who AFI is

- **Full name:** Agence Foncière Industrielle (AFI). Arabic: **الوكالة العقارية الصناعية**.
- **What it is:** a Tunisian public body, under the Ministry of Industry, Mines and Energy.
  - Created on 14 April 1973.
  - Current legal framework: Law n° 91-37 of 8 June 1991. It is a public industrial and commercial
    body with civil personality and financial autonomy.
- **What it does:** develops industrial land for investors:
  - finds and studies sites, in coordination with the ministries and with STEG, SONEDE and ONAS;
  - changes the land use and acquires the land;
  - builds roads, water, sanitation, electricity, lighting, fire protection and telecom;
  - sells or rents serviced lots and builds flexible industrial units;
  - supports investors on surface, location, financing and paperwork.
- **Key figures** (from the AFI website):
  - more than 50 years of activity;
  - about 115 industrial zones developed, more than 3,000 hectares;
  - more than 6,000 industrial companies installed;
  - long-term goal: 10,000 hectares of industrial land reserves.
- **Flagship projects:**
  - the aeronautics and space industrial complex;
  - Hutchinson-Tunisie in the Sousse zone;
  - the CEMIA aeronautics training centre in the Mghira zone.
- **Vision:** be the leader in developing industrial zones, with innovative and sustainable solutions
  that drive regional growth and jobs.
- **Mission:** high-quality industrial zones, modern infrastructure, efficient services, and an
  attractive environment for national and international investors.
- **Values:** Excellence, Innovation, Durabilité (sustainability), Collaboration, Intégrité
  (ethics, transparency).
- **Service quality:** the "Marhba" welcome-quality label. It covers:
  - quick and clear answers;
  - attention to people with specific needs and reduced mobility;
  - protection of personal data.

  The chatbot's tone should reflect this label.
- **Leadership:** the PDG is Kais MEJRI, according to *AFI Mag*, hors-série February 2025. Check this
  before showing it, because it can change.

### Public contact (official, safe to show)
- Head office: 9 et 13 rue Chott Mariem, Montplaisir, 1002 Tunis Belvédère
- Phone: +216 71 124 260, fax +216 71 124 268
- Email: bureau.citoyen@afi.nat.tn (citizen office), commercial.afi@afi.nat.tn (sales)
- Website: https://www.afi.nat.tn
- Regional offices: Béja, Sousse, Sfax, Gabès
- Opening hours:
  - Winter, Mon–Fri: 08:00–12:00 and 13:15–17:15.
  - Summer, Mon–Thu: 07:30–13:30. Friday: 07:30–13:00.
  - Ramadan, Mon–Thu: 08:00–14:30. Friday: 08:00–13:30.

Put these values in config (`.env` / settings). Do not hard-code them in prompts.

## 2. The logo

- The logo was renewed in 2023 ("new positioning, new offers, new promises, new markets").
- It has two parts:
  - **A symbol:** half-circles stacked and crossing each other, in the brand colours. They express
    development toward the future, innovation, exchange, complementarity and interactivity. The
    circular movement stands for rotation and energy.
  - **The name block**, to the right of the symbol: "AFI", then "Agence foncière industrielle", then
    the Arabic name. A horizontal version exists for signs and banners.
- Rules (from the guide, section "Les interdits"):
  - Use only the official file. Never redraw, recolour, stretch or distort it, and never change the
    spacing or proportions between the symbol and the text.
  - Scale it only proportionally.
  - **Clear space** around the logo = the height of the "A" in AFI. No text or graphic inside it.
  - Best on a white background. On a light or pastel background, use it as is. On a dark or busy
    photo, place it on a white or black rectangle.
  - Never put it on a background with a similar colour tone or a strong contrasting image.
  - On websites and apps the logo always goes **top left**. It may sit inside a circle or a square
    if the clear space is kept.
  - Monochrome versions: 100 % black (positive) or white (negative), on a plain background. Use them
    when colour is not possible.
- Digital use: export PNG/SVG from the vector PDF for the web. Never upscale a PNG.

## 3. Colours (official, from the brand guide)

The logo colours are a warm group and a blue group.

| Role | HEX | RGB | CMYK |
|---|---|---|---|
| Yellow | `#FFED00` | 255 237 0 | 0 0 100 0 |
| Orange-red | `#E94E1B` | 233 78 27 | 0 80 95 0 |
| Copper orange | `#CE651B` | 206 101 27 | 15 68 98 4 |
| Green | `#008D36` | 0 141 54 | 85 10 100 10 |
| Sky blue | `#04B4E3` | 4 180 227 | 72 4 5 0 |
| Steel blue | `#2C89AA` * | 44 137 170 | 78 30 22 5 |
| Ocean blue | `#0A6FA9` | 10 111 169 | 88 50 12 1 |
| Deep blue | `#17598B` | 23 89 139 | 93 62 23 5 |

\* The PDF prints `#04B4E3` for this colour by mistake. Its RGB values (44 137 170) give `#2C89AA`.

**Supporting colours** (backgrounds, cards, sections; soft sand, grey-blue and sage tones):
`#E0CBBD` `#E6E8F0` `#E3ECD6` `#D4BCB4` `#D4DFE4` `#D7E6B5` `#D2B7A3` `#BAD4DB` `#C6DBAE`
`#B2958E` `#B3B4B1` `#B7D599` `#B38972` `#A4B3B9` `#B0C09A`

How to use them in a UI. The guide does not cover interfaces, so this part is a recommendation:
- **White** is the main background, as the guide prefers. Supporting colours are for surfaces and
  sections, for example `#E6E8F0` or `#D4DFE4` for cards and the chat panel.
- **Deep blue `#17598B`** is the primary colour: header, primary buttons, links, the user's chat
  bubble with white text. **Ocean blue `#0A6FA9`** is for hover and active states.
- **Sky blue `#04B4E3`** and **green `#008D36`** are secondary accents: focus rings, badges, success
  states. Green can also mean "available" (for example, an available lot).
- **Orange-red `#E94E1B`** is a warm accent for highlights. Use it sparingly. Avoid it for errors,
  so it isn't read as danger.
- **Yellow `#FFED00`** is never used for text, which would be unreadable on white. Use it only as a
  small accent: a dot, an underline, or a thin strip.
- A nice brand signature, used once: a thin strip (3 px) of the logo colours under the header, for
  example deep blue 40 %, sky blue 18 %, green 18 %, yellow 12 %, orange-red 12 %.
- Check contrast (WCAG AA, 4.5:1 for body text):
  - `#17598B` on white passes, and white on `#17598B` passes.
  - `#04B4E3`, `#008D36` (for small text) and `#E94E1B` on white are weak for text. Use them for
    shapes, or darken them.
- Make all colours CSS variables / design tokens in one place.

## 4. Typography

- **Latin (French, English…): Arial**, as the guide requires: "AFI" and "Agence Foncière Industrielle"
  are set in Arial, chosen for impact, legibility and simplicity, and it must not be replaced in AFI
  communication. Use `font-family: Arial, Helvetica, sans-serif`.
- **Arabic: Monotype Koufi Bold** (institutional, modern Kufi) for titles. It is a commercial font:
  only embed it if AFI provides a licensed web font. Otherwise use a free Kufi-style fallback such as
  *Noto Kufi Arabic* for titles, with *Tajawal* or *Noto Sans Arabic* for body text. That fallback is
  our choice, not part of the guide.
- Arabic text must be right-to-left (`dir="rtl"`), with mirrored layout, in the chat bubbles too.

## 5. Voice and tone of the assistant

- Polite and welcoming, in the spirit of the "Marhba" label. Clear, short and factual: a public
  institution speaking to investors.
- Professional but warm. No slang unless the user writes in dialect; then answer in the same
  language and script.
- **Languages:** French is AFI's main working language. Arabic and English are expected, and
  Tunisian dialect (Arabic letters or arabizi) is common.
- Always cite the source of a fact, such as a document, an article, a page or a URL. Never invent
  numbers, prices or names. When unsure, give the official AFI contact above.
- Refuse off-topic requests politely and steer back to AFI's domain.
- Never show raw errors or stack traces.

## 6. What not to do

- Do not use any logo other than the official file, and do not make a "simplified" version.
- Do not invent new brand colours. Use the palette above, plus neutral greys and white.
- Do not use the ministry's or the government's emblems. They are not part of AFI's identity.
- Do not show private contact details. The only ones allowed are the public AFI contacts above.
- Do not present the chatbot as an official AFI service unless AFI has approved it. Add a short
  notice such as "Assistant d'information — les réponses ne remplacent pas un document officiel
  de l'AFI."

## 7. Deliverables I expect from you

1. A design-token file: colours, fonts, radius and spacing, from section 3 and section 4.
2. The header: logo top left with its clear space, the colour strip, and the product name.
3. A themed chat UI: bubbles, input, send button, typing indicator, source citations as links,
   and RTL support.
4. The assistant's system prompt updated with section 5 and the contact info from config.
5. A short note listing anything you could not match exactly to the guide, and why.
