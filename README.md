# ChippedBox

ChippedBox is a browser-based chiptune editor built on [BeepBox](https://www.beepbox.co) by John Nesky. It focuses on the sound chips of retro consoles, built to sound like the real hardware. It currently has the NES's 2A03 (pulse, triangle, noise and DPCM samples) and the VRC6 expansion chip, with chips from other consoles to follow.

It is in **alpha**. See [CHANGELOG.md](CHANGELOG.md) for everything that changed since BeepBox 2.3.

## Use it

Open the live site linked in this repository's description. Songs are saved in the page URL, so copy the URL to share or keep a song. You can also export songs as JSON, WAV or a standalone `.html` player.

Custom DPCM samples load from links, so the file must be hosted somewhere public that allows cross-site loading.

## Build it

You need Node.js 22 and Rust with the `wasm32-unknown-unknown` target.

```sh
npm --prefix web install
npm run build      # builds the engine (WebAssembly) and the site into website/
npm run serve      # serves website/ on http://localhost:8000/
npm run dev        # live-reloading dev server on http://127.0.0.1:5173/
```

The source is in `web/src/` (SolidJS/TypeScript editor), `engine/crates/` (Rust audio engine) and `runtime/` (AudioWorklet host).

## Releases

The live site is deployed from GitHub releases, not from `main`. Publishing a release runs `.github/workflows/pages.yml`, which builds that release's tag and deploys it to GitHub Pages.

## License

MIT. See [LICENSE](LICENSE). ChippedBox includes code from BeepBox, copyright John Nesky, under the same license.
