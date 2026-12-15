# Restyle one action

Duke wants to explore styling before we settle the API.
Use the purchase task from the private UI proof.
Make the intake button blue and full width.
Keep the review button green at its own width.

## Try it

Use the [trial tools](../proof/README.md) and jq.
Run in this folder.

```sh
bash setup.sh ../proof/materialize.sh
```

The script restores two separate copies.
It runs Tailwind 4.3.5 through Vite.
It records each button in the browser.
It runs the request task with three users for each build.
See the images and JSON files in the run folder.

## What changed

In the first copy we passed classes to the intake button.
The view forwards them to the control.
The operations and server stayed the same.

```tsx
<Desk
  classNames={{
    intakeSubmit:
      "w-full rounded-xl bg-[#1d4ed8] min-h-12",
  }}
/>
```

With the plain import only the width changed.
The default sheet won for colour, height and corners.
With the same CSS in the components layer,
the button became blue with a height of 48px.
The review button stayed green at 38px.

```css
@import "./desk.css" layer(components);
```

In the second copy the app alone did this.

```css
[data-tk="intake"] button[type="submit"] {
  @apply w-full rounded-xl bg-[#1d4ed8] min-h-12;
}
```

Both buttons matched the layered run on all four checks.
The original package digest and page stayed the same.
Each run checked the draft, focus, return reason,
second decision, narrow screen and server restart.

## What to try next

The app rule depends on the HTML inside the form.
It would catch a second submit button there too.
Try giving the action its own stable name.
Keep the name when a second view draws that action.
Keep the styling choice out of the operations.
The prop above belongs to the trial only.
