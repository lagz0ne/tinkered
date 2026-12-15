import { Input } from "@base-ui/react/input";
import { useData, useRun } from "@tinkered/react";
import { useId, type ReactNode } from "react";

import type { Ui } from "./contract";
import { parts, worklist, type Worklist as Model } from "./index";

/**
 * The control of one field, with the props every control shares: a Base UI Input for text and
 * numbers, a native select for options.
 */
function Entry(props: {
  field: Ui.Field;
  value: string;
  change: (next: string) => void;
  shared: Record<string, unknown>;
}) {
  const { field, value, change, shared } = props;
  return field.type === "select" ? (
    <select {...shared} value={value} onChange={(e) => change(e.target.value)}>
      <option value="">Choose…</option>
      {(field.options ?? []).map((one) => (
        <option key={one} value={one}>
          {one}
        </option>
      ))}
    </select>
  ) : (
    <Input
      {...shared}
      type="text"
      inputMode={field.type === "number" ? "decimal" : undefined}
      value={value}
      onValueChange={change}
    />
  );
}

/** One control of a form. The view never checks a value: the server answers `needs`. */
function Control(props: { form: Model.Form; field: Ui.Field; locked: boolean; id: string }) {
  const { form, field, locked, id } = props;
  const edit = useRun(worklist.edit);
  const target = { id: form.id, action: form.action };
  const change = (next: string) => edit.run({ input: { target, key: field.key, value: next } });

  const named = form.field === field.key;
  const wanted = form.state === "needs" && named;
  const shared = {
    id,
    name: field.key,
    disabled: locked,
    "aria-required": field.required,
    "aria-invalid": wanted,
    "aria-describedby": wanted ? `${id}-why` : undefined,
    autoFocus: named && form.focus > 0,
    className: "tk-input",
  };

  return (
    <div className="tk-field" data-tk="field" data-wanted={wanted || undefined}>
      <label className="tk-label" htmlFor={id}>
        {field.label}
        {field.required ? <span aria-hidden="true"> *</span> : null}
      </label>
      <Entry field={field} value={form.values[field.key] ?? ""} change={change} shared={shared} />
      {wanted ? (
        <p className="tk-why" id={`${id}-why`}>
          {form.message}
        </p>
      ) : null}
    </div>
  );
}

/** The stale answer's one explicit rebase: the draft moves to the row's version now. */
function Rebase(props: { form: Model.Form; offered: boolean }) {
  const { form, offered } = props;
  const open = useRun(worklist.open);
  const target = { id: form.id, action: form.action };
  if (form.state !== "stale" || form.action === "create" || !offered) return null;

  return (
    <>
      {" "}
      <button
        className="tk-link"
        type="button"
        onClick={() => open.run({ input: { target, values: {} } })}
      >
        Keep my draft on the new version
      </button>
    </>
  );
}

/**
 * A form's status line. A `needs` for a control the form does not draw shows its message
 * here, so it is never lost.
 */
function Answer(props: {
  form: Model.Form;
  fields: Ui.Field[];
  offered: boolean;
  locked: boolean;
}) {
  const { form, fields, offered, locked } = props;
  const unknown = form.state === "unknown";
  const drawn = fields.some((one) => one.key === form.field);
  const answer = {
    idle: "",
    pending: "Sending…",
    done: form.message,
    needs: drawn ? "" : form.message,
    refused: form.message,
    stale: form.message,
    unknown: "We could not confirm this. Retry sends the same request.",
  }[form.state];
  const gone = offered || unknown ? "" : "This action is no longer offered.";
  const wait = locked && !unknown ? "Another action on this row is waiting." : "";
  const note = [answer, gone, wait].filter((one) => one !== "").join(" ");
  if (note === "") return null;

  return (
    <p className={`tk-note tk-${form.state}`} role="status">
      {note}
      <Rebase form={form} offered={offered} />
    </p>
  );
}

/**
 * A form and its answer. Pending disables the button; unknown locks the draft until retry.
 * A form whose action is withdrawn keeps its draft and answer on screen, and sends only a
 * retry of its unknown request.
 */
function Sheet(props: {
  form: Model.Form;
  fields: Ui.Field[];
  label: string;
  title: string;
  offered: boolean;
  /** Another action of the same row has a request out or unknown: this one waits. */
  locked: boolean;
  /** The submit button's part name: `intake-submit` or `row-submit`, the same on every screen. */
  hook: string;
}) {
  const { form, fields, label, title, offered, locked, hook } = props;
  const send = useRun(worklist.send);
  const retry = useRun(worklist.retry);
  const target = { id: form.id, action: form.action };
  const base = useId();

  const pending = form.state === "pending";
  const unknown = form.state === "unknown";
  return (
    <form
      className="tk-form"
      data-tk="form"
      data-state={form.state}
      aria-label={title}
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        if (unknown) retry.run({ input: target });
        else send.run({ input: target });
      }}
    >
      {fields.map((field) => (
        <Control
          key={`${field.key}:${form.focus}`}
          form={form}
          field={field}
          locked={pending || unknown || !offered}
          id={`${base}-${field.key}`}
        />
      ))}
      <Answer form={form} fields={fields} offered={offered} locked={locked} />
      <button
        className="tk-button"
        type="submit"
        data-tk={hook}
        disabled={pending || (!unknown && (!offered || locked))}
      >
        {unknown ? "Retry" : label}
      </button>
    </form>
  );
}

/** The picked form of a row. Its action may be gone: the form stays, from its own record. */
function Picked(props: { form: Model.Form; row?: Ui.Row; locked: boolean }) {
  const { form, row, locked } = props;
  const action = row?.actions.find((one) => one.key === form.action);
  const title = row ? `${form.label}: ${row.title}` : form.label;
  return (
    <Sheet
      form={form}
      fields={action?.fields ?? form.fields ?? []}
      label={action?.label ?? form.label}
      title={title}
      offered={!!action}
      locked={locked}
      hook="row-submit"
    />
  );
}

/** One row, with its actions and its picked form when it is selected. */
function Row(props: { row: Ui.Row; pick: Model.Target; form?: Model.Form; locked: boolean }) {
  const { row, pick, form, locked } = props;
  const choose = useRun(worklist.pick);
  const open = pick.id === row.id;
  return (
    <li className="tk-row" data-tk="row" data-open={open || undefined}>
      <button
        className="tk-row-head"
        type="button"
        aria-expanded={open}
        onClick={() => choose.run({ input: { id: open ? "" : row.id, action: "" } })}
      >
        <span className="tk-row-title">{row.title}</span>
        <span className="tk-badge">{row.status}</span>
        <span className="tk-row-detail">{row.detail}</span>
      </button>
      {open && row.actions.length > 0 ? (
        <div className="tk-actions" role="group" aria-label={`Actions for ${row.title}`}>
          {row.actions.map((one) => (
            <button
              key={one.key}
              className="tk-chip"
              type="button"
              aria-pressed={one.key === pick.action}
              onClick={() => choose.run({ input: { id: row.id, action: one.key } })}
            >
              {one.label}
            </button>
          ))}
        </div>
      ) : null}
      {open && form ? <Picked form={form} row={row} locked={locked} /> : null}
    </li>
  );
}

/**
 * The list: search over title, detail and status, then the rows. A picked form whose row the
 * search hides shows below the list. A picked form whose row left the screen is not drawn
 * here: the worklist's status line names it, with no row title, id or draft.
 */
function List(props: { screen: Ui.Screen }) {
  const { screen } = props;
  const query = useData(worklist.query);
  const pick = useData(worklist.selected);
  const { word, rows, row: drawn, selectedRow: readable, picked: form, locked } = useData(parts);
  const search = useRun(worklist.search);

  return (
    <section className="tk-card" data-tk="list" aria-label={screen.listTitle}>
      <h2 className="tk-title">{screen.listTitle}</h2>
      <input
        className="tk-input tk-search"
        type="search"
        aria-label={`Search ${screen.listTitle}`}
        placeholder="Search"
        value={query}
        onChange={(e) => search.run({ input: e.target.value })}
      />
      {rows.length === 0 ? (
        <p className="tk-empty">{word === "" ? "Nothing here yet." : "No match."}</p>
      ) : (
        <ul className="tk-rows">
          {rows.map((row) => (
            <Row
              key={row.id}
              row={row}
              pick={pick}
              form={row.id === pick.id ? form : undefined}
              locked={locked}
            />
          ))}
        </ul>
      )}
      {form && readable && !drawn ? (
        <div className="tk-row" data-tk="picked" data-open>
          <Picked form={form} row={readable} locked={locked} />
        </div>
      ) : null}
    </section>
  );
}

/** Selects a form the page does not draw, as it is: only its own rebase moves its version. */
function Reveal(props: { form: Model.Form; screen: Ui.Screen }) {
  const { form, screen } = props;
  const pick = useRun(worklist.pick);
  const row = screen.rows.find((one) => one.id === form.id);
  const offered = !!row?.actions.some((one) => one.key === form.action);
  if (form.action === "create" || !offered) return null;

  return (
    <button
      className="tk-link"
      type="button"
      onClick={() => pick.run({ input: { id: form.id, action: form.action } })}
    >
      Open
    </button>
  );
}

/**
 * A form the page does not draw, with a request out or an answer to show: one status line.
 * Unknown gets one Retry, which sends the same request; pending shows no button, so nothing
 * goes out twice. Needs, refused and stale show the server's message once, and an Open
 * button when the row still offers the action: it selects the form as it is, and the form's
 * "Keep my draft on the new version" is the one explicit rebase. A row the screen no longer
 * has is named by the action's label only: no row title, id or draft.
 */
function Unsure(props: { form: Model.Form; screen: Ui.Screen }) {
  const { form, screen } = props;
  const retry = useRun(worklist.retry);
  const row = screen.rows.find((one) => one.id === form.id);
  const named = row ? `${form.label}: ${row.title}` : form.label;
  const what = form.action === "create" ? screen.formTitle : named;

  if (form.state === "pending") {
    return (
      <p className="tk-note" role="status" data-tk="outstanding">
        Sending {what}…
      </p>
    );
  }
  if (form.state === "unknown") {
    return (
      <p className="tk-note tk-unknown" role="status" data-tk="outstanding">
        We could not confirm {what}. Retry sends the same request.{" "}
        <button
          className="tk-link"
          type="button"
          onClick={() => retry.run({ input: { id: form.id, action: form.action } })}
        >
          Retry
        </button>
      </p>
    );
  }
  if (form.state === "idle" || form.state === "done") return null;

  return (
    <p className={`tk-note tk-${form.state}`} role="status" data-tk="outstanding">
      {what}: {form.message} <Reveal form={form} screen={screen} />
    </p>
  );
}

/** The "Try again" link: one more read of the screen. */
function Again() {
  const refresh = useRun(worklist.refresh);
  return (
    <button className="tk-link" type="button" onClick={() => refresh.run()}>
      Try again
    </button>
  );
}

/** What a screen shows before its first read lands, or when that read failed. */
function Loading(props: { part: string }) {
  const failed = useData(worklist.readFailed);
  return (
    <main className="tk-worklist" data-tk={props.part}>
      <p className="tk-note" role="status">
        {failed ? "Could not load. " : "Loading…"}
        {failed ? <Again /> : null}
      </p>
    </main>
  );
}

/**
 * One screen of the worklist. `intake` and `inbox` say which parts the screen draws. Every form
 * the screen does not draw, with a request out or an answer to show, gets one status line, so
 * an answer or a Retry follows the person to any screen. A screen that draws both parts, as
 * Worklist does, shows each form once.
 */
function Frame(props: {
  part: string;
  screen: Ui.Screen;
  intake: boolean;
  inbox: boolean;
  head?: ReactNode;
  children: ReactNode;
}) {
  const { part, screen, intake, inbox, head, children } = props;
  const failed = useData(worklist.readFailed);
  const hidden =
    useData(parts).offscreen[intake && inbox ? "worklist" : intake ? "intake" : "inbox"];
  return (
    <main className="tk-worklist" data-tk={part}>
      {head}
      {failed ? (
        <p className="tk-note tk-refused" role="status">
          Could not refresh. Showing the last list. <Again />
        </p>
      ) : null}
      {hidden.map((form) => (
        <Unsure key={JSON.stringify([form.id, form.action])} form={form} screen={screen} />
      ))}
      {children}
    </main>
  );
}

/** The intake card. An empty `submit` label hides it: a read-only viewer. */
function IntakeCard(props: { screen: Ui.Screen }) {
  const { screen } = props;
  const intake = useData(parts).draft;
  if (!intake) return null;

  return (
    <section className="tk-card" data-tk="intake" aria-label={screen.formTitle}>
      <h2 className="tk-title">{screen.formTitle}</h2>
      <Sheet
        form={intake}
        fields={intake.fields ?? screen.fields}
        label={screen.submit}
        title={screen.formTitle}
        offered
        locked={false}
        hook="intake-submit"
      />
    </section>
  );
}

/**
 * The worklist page: the intake and the inbox side by side. The app installs `worklist` and runs
 * `refresh` before the first render and after each server update. An empty `submit` label
 * hides the intake: a read-only viewer. Done needs no status line: the refreshed row shows
 * its new status.
 */
export function Worklist() {
  const screen = useData(worklist.screen);
  if (!screen) return <Loading part="worklist" />;

  const head = (
    <header className="tk-head">
      <h1 className="tk-h1">{screen.title}</h1>
      <p className="tk-caption">{screen.caption}</p>
    </header>
  );
  return (
    <Frame part="worklist" screen={screen} intake inbox head={head}>
      <div className="tk-layout" data-solo={screen.submit === "" || undefined}>
        <IntakeCard screen={screen} />
        <List screen={screen} />
      </div>
    </Frame>
  );
}

/**
 * The intake alone, for a screen of its own. It reads the same worklist as Worklist and Inbox, so a
 * draft, a selection and an answer survive a move between screens. Row answers and Retry
 * show here as status lines.
 */
export function Intake() {
  const screen = useData(worklist.screen);
  if (!screen) return <Loading part="worklist-intake" />;

  return (
    <Frame part="worklist-intake" screen={screen} intake inbox={false}>
      <div className="tk-layout" data-solo>
        <IntakeCard screen={screen} />
      </div>
    </Frame>
  );
}

/**
 * The inbox alone, for a screen of its own: search, rows, the selected action and its form.
 * An answer or Retry of the intake shows here as a status line.
 */
export function Inbox() {
  const screen = useData(worklist.screen);
  if (!screen) return <Loading part="worklist-inbox" />;

  return (
    <Frame part="worklist-inbox" screen={screen} intake={false} inbox>
      <div className="tk-layout" data-solo>
        <List screen={screen} />
      </div>
    </Frame>
  );
}
