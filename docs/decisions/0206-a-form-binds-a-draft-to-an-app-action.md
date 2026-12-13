# 0206 A form binds a draft to an app action

Date: 2026-12-13. Status: proposed.
Builds on ADR 0200.

## Why

An app can rename an issue or change a profile.
Both forms need a draft, validation, a way to
submit and a way to show a failed submit.
Only the app knows what the values mean.
Duke asked for primitives on 2026-12-13.

## Precedent

A native form groups fields and submits them.
In `examples/react/form.tsx`, the capsule keeps
a draft and calls a post op through a slot.
Base UI supplies controls and focus behavior.
Keep those jobs separate.

## Proposed decisions

1. **Define the contract once.**
   The app gives `form` a label and the schemas
   for the input and reply.
   Each form has its own draft, field errors
   and submit status.
   A field name must be a key of that draft.
   The tab checks the input before sending.
   Invalid input stays available to edit.

2. **Bind the app action on the server.**
   The server half checks the input and runs
   the app guard before the app action.
   The guard has no default.
   The action owns all writes and business rules.
   The form knows no table or record type.
   A form with an app action needs no second
   copy of that action in the browser.

3. **Keep one submit in flight per form.**
   Refuse a second submit until the first ends.
   A failure keeps the draft and shows the reason.
   Only an explicit submit can try again.
   A lost reply must not show success.
   The app decides what to do after success.
   A dialog can close while a page stays open.
   The form has no rule about opening a dialog.

4. **Bind parts to the same form.**
   The root owns submit and form feedback.
   Each field binds its value, label and errors.
   Submit reflects the pending state.
   Use the existing React hooks inside the parts.
   Another view can use the public capsule.
   The shared browser checks must catch feedback
   hidden by a view or its stylesheet.

## Example for discussion

The app defines two contracts.
Both use the same `form` from `@tinkered/ui/form`.

```ts
import { form } from "@tinkered/ui/form"
import { z } from "zod/mini"

const text = z.string().check(z.trim(), z.minLength(1))
const saved = z.object({ id: z.string() })

export const profile = form({
  label: "profile.rename",
  input: z.object({ displayName: text }),
  output: saved,
})

export const project = form({
  label: "project.create",
  input: z.object({ name: text, public: z.boolean() }),
  output: saved,
})
```

The app defines its guard and action on the server.
The server entry exports `formServer`.
The install lines for the profile are:

```ts
// Server
formServer(profile, {
  guard: [signedIn],
  submit: renameProfile,
})

// Tab
profile.browser({ via: ws.client })
```

The app places the same parts on a page
or inside a dialog.
The view entry is `@tinkered/ui/form/view`.

```tsx
import { formView } from "@tinkered/ui/form/view"

const Profile = formView(profile)
const Project = formView(project)

function ProfilePage() {
  return (
    <Profile.Root>
      <Profile.Field name="displayName" label="Name" />
      <Profile.Submit>Save</Profile.Submit>
    </Profile.Root>
  )
}

function NewProject() {
  return (
    <Project.Root>
      <Project.Field name="name" label="Project" />
      <Project.Checkbox name="public" label="Public" />
      <Project.Submit>Create</Project.Submit>
    </Project.Root>
  )
}
```

## Checks before shipping

Prove the field name check with a type test.
TypeScript must reject the wrong name even
when the field sits inside another element.
Bind the parts once outside the render function.
Test two unrelated drafts in one tab.
Run the same tests on two views through
`@tinkered/ui/form/testing`.
Keep the test runner out of the page.

ADR 0207 describes one app example.
Its team guard, version check and issue storage
stay in that app.
