# Third Plate

Find a moving light in two exposures of the night sky. Predict where it will land before you uncover the third. Third Plate is an offline blink comparator for astronomy clubs, with two practice fields and a light table for the club’s own telescope images.

![Larkspur drift. Field stars coincide in white after alignment. An amber point on plate A reappears up and to the right in blue on plate B. Enlargements show the same sky eight minutes apart.](larkspur-pair.png)

## Take an observing turn

From this checkout, open the observing table’s local HTML file in a browser. The packaged launcher opens the same instrument from any directory. It needs Python 3.11 or later. [Observing table](../src/one_row_apart/third_plate_assets/index.html)

```sh
python3 -m pip install -e .
one-row-apart blink
```

1. Start with **Larkspur drift**. Choose **Blink A / B** to alternate the first two exposures. Toggle **Align stars** to see how far the camera shifted. **Colour pair** gives a still view with earlier light in amber and later light in blue.
2. Click the moving light on A, then on B. Each mark snaps to the light-weighted centre of a source. A fixed star gives you another turn. **Mark by coordinates** accepts pixel positions on A’s grid, with (1, 1) at the lower left. **Observer’s hint** gives a starting point on either practice field.
3. Read the predicted position, then choose **Commit prediction & open C**. The instrument uses the actual time between exposures. It aligns C independently and looks within three pixels of your prediction. The amber circle marks the prediction and a blue ring marks a measured source.
4. Try **Saltmarsh crossing** for another observing night. An observer can also **Record no candidate & open C** when the first two plates show no convincing motion.

`one-row-apart blink --no-browser` prints the local file URL.

## Bring the club’s sky

Choose **Load FITS triplet** and select three images together. Third Plate reads the files locally and orders them by their UTC `DATE-OBS` headers, including across midnight. Use a date and time such as `2026-12-28T20:08:00`. The instrument reads fractional seconds to millisecond precision.

- Use uncompressed, two-dimensional primary FITS images with matching dimensions, 32–1024 pixels per axis and up to 16 MiB per file.
- The reader accepts `BITPIX` values 8, 16, 32, −32 and −64. It applies `BSCALE` and `BZERO`, and excludes integer `BLANK` samples and nonfinite values. [FITS primary array guide](https://fits.gsfc.nasa.gov/users_guide/users_guide/node25.html)
- Keep the field orientation and scale fixed. Registration fits a translation of up to a third of each axis using shared, isolated stars. The readout gives the number of guide stars and their root-mean-square alignment error in pixels.
- Positions and speeds are in detector pixels and pixels per minute. A nearby field star, several possible matches, empty sky, a prediction off the detector and a plate that cannot be aligned each have their own outcome.
