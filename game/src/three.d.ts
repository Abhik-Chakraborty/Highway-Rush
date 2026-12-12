// Ambient declarations for the modules the game loads at runtime from a CDN
// via the page's <script type="importmap"> (three 0.170.0). No npm package is
// installed or bundled: tsc only needs these so the bare specifiers resolve.
// The game code is a faithful port of the original and uses Three.js loosely,
// so the surface is typed as `any` on purpose.
declare module 'three' {
  const THREE: any;
  export = THREE;
}

declare module 'three/addons/*' {
  const mod: any;
  export = mod;
}

interface Window {
  // debug handle exposed with ?debug in the URL (unchanged from the original)
  __hr?: any;
}
