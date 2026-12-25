# Stillturn

Make a stop-motion film on your kitchen table. Put a paper plane in front of the camera, take a frame, and move it a little. Stillturn lets you line up each pose against the last one and hold the landing as long as it needs. The film you give your audience is also the file another animator can open and edit.

<img src="air-mail.png" width="480" height="320" alt="A folded coral and cream paper plane flies over a row of rooftops toward a yellow sun.">

*Air Mail* is an actual Stillturn export. Its eight poses play for twelve ticks at eight frames per second. Download the original PNG and choose **Open film** to take it apart. [Air Mail](air-mail.png)

## Open the camera desk

From a local checkout, open the desk file in a browser. The camera, filmstrip and export run on your device. [Open Stillturn](../src/one_row_apart/stillturn_assets/index.html)

For the installed launcher, use Python 3.11 or newer.

```sh
python3 -m pip install -e .
one-row-apart animate
```

Use `one-row-apart animate --no-browser` to print its local file URL.

## Make the landing last

1. Press **Play loop** to screen *Air Mail*. Stop playback and select frame 8 in the filmstrip. Its exposure is four ticks, or half a second.
2. Change **Selected exposure** to 8. The film now lasts two seconds. **Film speed** changes the pace of the whole film. **Move earlier**, **Move later** and **Remove frame** act on the selected picture. **Undo edit** restores the last edit.
3. Choose **Save film**. Open the downloaded PNG in a browser to screen it. On a second device running Stillturn, choose **Open film** and select frame 8. Its eight-tick hold is there to edit again.

## Shoot your own

- Choose **New film** and give it a title. **Start camera** asks the browser to use your camera. Take a frame, turn on **Onion skin**, then move the object. A faint copy of the last capture helps you judge the distance. **Take frame** records the clean camera picture. **Stop camera** releases the device.
- **Add photos** brings in JPEG, PNG or WebP stills from a phone or camera. The pictures append in file-picker order. The entire image fits inside a 480 × 320 frame, with a dark matte around narrower or wider shots. Select any two consecutive poses in turn, or enable **Onion skin** while editing to compare them on the same screen.
- A film holds up to 72 pictures. Each exposure lasts 1–24 ticks, at a film speed of 1–24 fps. Imported photos may be up to 20 MiB each.
- Save before closing the tab. The looping PNG contains the film-resolution pictures, title and timings. Keep the downloaded original for editing. **Open film** reads Stillturn exports. For an individual photo, use **Add photos**. The file uses standard animation frames and delays. [PNG animation format](https://www.w3.org/TR/png-3/)
- Use a browser with Canvas, image decoding and Compression Streams support. When a browser or device cannot supply a camera, the photo workflow works from disk with the network off.
