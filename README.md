# Furcifer

![React](https://img.shields.io/badge/React-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-000000?style=for-the-badge&logo=threedotjs&logoColor=white)
![React Three Fiber](https://img.shields.io/badge/React%20Three%20Fiber-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![GSAP](https://img.shields.io/badge/GSAP-88CE02?style=for-the-badge&logo=greensock&logoColor=black)

Furcifer is an interactive, scroll-driven visual study of a panther chameleon (*Furcifer pardalis*). It combines a full-screen WebGL scene with an editorial, five-chapter story: scroll to travel around the chameleon, explore its changing colors, and interact directly with its head, eyes, body, and tail.

The experience is designed for both desktop and touch-screen browsers. It is built with React, TypeScript, Three.js, React Three Fiber, and Vite.

## Experience

The page follows the chameleon through five scroll-driven chapters:

1. **Canopy** — Meet the chameleon and its mossy perch.
2. **Chromatics** — Explore the color and scale detail across its flank.
3. **Optics** — Focus on its independently moving eyes.
4. **Gait** — Follow its careful, gripping stride.
5. **Coil** — Discover the curled, prehensile tail.

As you scroll, the camera moves between views and the chameleon's palette changes. The navigation links at the top jump to chapters, the progress bar follows scroll position, and **Reset Pose** resets the interaction pose. Use **Show Controls** and **Hide Controls** to toggle the on-screen hints.

### Controls

| Action | Result |
| --- | --- |
| Scroll vertically | Move through the chapters and their camera views |
| Move the pointer over the scene | Influence the chameleon's head, eye focus, lighting, and camera |
| Click or tap the chameleon | Trigger a color ripple and a localized response |
| Press and hold the body | Trigger a defensive inflation response |
| Swipe horizontally across the scene | Turn the chameleon's head |
| Tap an eye | Direct that eye's focus toward the touch |
| Tap the tail | Release or recoil the tail |
| Select **Reset Pose** | Reset the animated pose |

## Getting started

### Requirements

- [Node.js](https://nodejs.org/) and npm
- A modern desktop or mobile browser with WebGL support

### Install dependencies

```sh
npm install
```

### Start the development server

```sh
npm run dev
```

Vite prints the local address when the server starts. The configured default is `http://localhost:3000`.

## Scripts

```sh
npm run dev      # Start the Vite development server on port 3000
npm run build    # Create a Vite production build
npm run preview  # Serve the production build locally
npm run lint     # Run TypeScript checks without emitting files
```

The production build is written to `dist/`. Run `npm run build` before `npm run preview`.

## Project structure

```text
.
├── public/
│   └── assets/                 # Static image assets used by the experience
├── src/
│   ├── App.tsx                 # Chapter content, navigation, controls, and app state
│   ├── index.css               # Global styles
│   ├── main.tsx                # React application entry point
│   └── scene/
│       ├── RealChameleonScene.tsx # Active interactive chameleon scene
│       ├── ChameleonScene.tsx  # Procedural Three.js chameleon scene implementation
│       ├── chameleonGeometry.ts
│       ├── chameleonShader.ts
│       ├── branchEnvironment.ts
│       ├── palette.ts          # Chameleon color palettes
│       ├── textures.ts
│       └── types.ts            # Shared scene and interaction types
├── index.html                  # Document metadata and font loading
├── package.json                # Dependencies and npm scripts
└── vite.config.ts              # Vite configuration
```

`App.tsx` composes the chapter-based page and connects its UI to the scene. The active scene is `RealChameleonScene.tsx`; the procedural scene and its geometry, shader, texture, and environment modules are also included in `src/scene/`.

## Technology

- **React** and **TypeScript** for the application and UI
- **Three.js** and **React Three Fiber** for WebGL rendering and scene interaction
- **GSAP ScrollTrigger** for scroll-driven chapter progress
- **Tailwind CSS** for styling
- **Lucide React** for interface icons
- **Vite** for local development and production builds

## Company

Offered by [Oheo ltd](https://oheo.site).

## Accessibility and browser notes

- The scene responds to the operating system's `prefers-reduced-motion` setting.
- The scene is rendered with WebGL; a browser or device without WebGL support cannot display it as intended.
- Pointer and touch gestures are supported. Keyboard-accessible controls are provided for the page's buttons and navigation.

## License

The project is provided under the MIT License; see [LICENSE](LICENSE). The license applies to the project's code and documentation. Third-party dependencies, fonts, and media assets may be subject to their own terms.

## Credits and contributions

Contributions are welcome. For changes, please keep the existing TypeScript and React patterns, and run the relevant checks before submitting a pull request:

```sh
npm run lint
npm run build
```