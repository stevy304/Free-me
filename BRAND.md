# Getplay brand

Getplay (getplay.com, formerly Free Me) is a vertical short-video app in a glassmorphism / spatial-glass style. The look
is original to Getplay: nothing is copied from other video apps. Use the same elements the same way everywhere (app,
website, thumbnails, posters, social media).

Code: `getplay/src/index.css` (tokens and the `.glass` surface), `getplay/src/components/GlassCard.tsx`,
`apps/web/src/app/globals.css`, `apps/web/src/components/Logo.tsx`. Icons: `getplay/public/` (`getplay-mark.svg`,
`getplay-icon-light.svg`, `getplay-icon-dark.svg`).

## The mark

Three slanted bands cut from offset circles: lime `#C6FF3D`, hot pink `#FF3D81`, electric blue `#3D5BFF`. On the white
app icon the top band is ink `#0A0A0F` so it stays visible. The wordmark is "Getplay" in Unbounded 700.

## Colours

| Name | Hex | Use |
| --- | --- | --- |
| Base | `#0A0A0F` | Background |
| Lime | `#C6FF3D` | Brand, active tab underline, progress line, hover glow, Create button |
| Pink | `#FF3D81` | Accent, Create button edge, Like |
| Blue | `#3D5BFF` | Accent, Create button edge |
| White | `#FFFFFF` | All text (at least 4.5:1 against the glass) |

The background is a mesh of large, slow, heavily blurred (120px+) lime, pink and blue blobs at 25-40% opacity.

## Glass

Every surface is a frosted panel: `rgba(255,255,255,0.10-0.14)` fill, `backdrop-filter: blur(24px) saturate(1.4)`,
1px `rgba(255,255,255,0.22)` border, 24px radius, soft shadow with an inner top highlight. Browsers without
`backdrop-filter` get a solid `rgba(20,20,28,0.85)` panel. On hover and press a panel lifts 4px, its border brightens
and it glows lime (`0 0 24px rgba(198,255,61,0.35)`), with spring motion (Framer Motion).

## Type and icons

- **Unbounded** 700: logo and big headings. **Inter** 500/600: UI text.
- lucide-react line icons, 2px rounded stroke. Touch targets are at least 44px and every icon button has an `aria-label`.

## Words

Getplay uses plain words: Home, Explore, Create, Inbox, Profile, Like, Comment, Save, Share, Follow.

## Protecting it

Not legal advice: register the Getplay name and mark as trademarks in the countries it operates in, and confirm the
steps with an intellectual-property lawyer.
