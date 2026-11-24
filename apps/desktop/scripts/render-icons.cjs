// Renders the pictures of the application icon from its source, apps/desktop/build/icon.svg.
// Run through `pnpm icons` after the artwork changed, and commit what it writes.
//
// It runs in the runtime of the app, which is the one tool at hand that draws an SVG exactly as the
// app would. That is why it is CommonJS: the runtime starts a script of that kind without a build.

const { app, BrowserWindow } = require("electron")
const { readFileSync, writeFileSync } = require("node:fs")
const { join } = require("node:path")

const SIZE = 1024
const build = join(__dirname, "..", "build")

// The whole square for Windows and Linux. For macOS the picture is smaller on an empty square: every
// icon there leaves that margin, and one that does not looks larger than all the others in the Dock.
const PICTURES = [
  { file: "icon.png", share: 1 },
  { file: "icon-mac.png", share: 824 / 1024 },
]

async function render(svg, share) {
  const window = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true },
  })
  const side = Math.round(SIZE * share)
  const page = `<body style="margin:0;width:${SIZE}px;height:${SIZE}px;display:grid;place-items:center;background:transparent">
    <img width="${side}" height="${side}" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}">
  </body>`
  await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`)
  await window.webContents.executeJavaScript("document.images[0].decode()")
  await new Promise((resolve) => setTimeout(resolve, 200))
  const image = await window.webContents.capturePage()
  window.destroy()
  const { width, height } = image.getSize()
  if (width !== SIZE || height !== SIZE) {
    throw new Error(`The picture came out ${width} by ${height}, not ${SIZE} by ${SIZE}.`)
  }
  return image.toPNG()
}

app.disableHardwareAcceleration()
// The windows come and go one at a time. Without this the runtime would quit when the first one closes.
app.on("window-all-closed", () => undefined)
app
  .whenReady()
  .then(async () => {
    const svg = readFileSync(join(build, "icon.svg"), "utf8")
    for (const picture of PICTURES) {
      writeFileSync(join(build, picture.file), await render(svg, picture.share))
      console.log(`Wrote apps/desktop/build/${picture.file}`)
    }
    app.exit(0)
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
