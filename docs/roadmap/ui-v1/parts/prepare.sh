#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
top=$PWD
cd "$(cat work.path)"
mkdir -p logs
cp packages/ui/src/view.tsx "$top/before.tsx"
cp apps/requests/cmds/client.tsx "$top/before-client.tsx"
sed -i '
/^  offered: boolean;$/a\  submitClassName?: string;
s/className="tk-button" type="submit"/className={["tk-button", props.submitClassName].filter(Boolean).join(" ")} type="submit"/
s/export function Desk() {/export function Desk(props: { classNames?: { intakeSubmit?: string } }) {/
 /form={intake}/a\              submitClassName={props.classNames?.intakeSubmit}
' packages/ui/src/view.tsx
sed -i '1i import "../host.css";
s|<Desk />|<Desk classNames={{ intakeSubmit: "w-full rounded-xl bg-[#1d4ed8] min-h-12" }} />|
' apps/requests/cmds/client.tsx
sed -i '1i import tailwindcss from "@tailwindcss/vite";
 /defineConfig({/a\  plugins: [tailwindcss()],
' apps/requests/vite.config.ts
cat >apps/requests/host.css <<'CSS'
@import "tailwindcss" source(none);
@source "./cmds/client.tsx";
CSS
(cd packages/ui; vp fmt src/view.tsx; node node_modules/@tinkered/cli/dist/cli.mjs check --write)
(cd apps/requests; vp fmt vite.config.ts cmds/client.tsx host.css; node node_modules/@tinkered/cli/dist/cli.mjs check --write)
