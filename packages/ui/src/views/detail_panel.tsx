import { allMethods, type Emission, implementedMethods, type Field, type Method, type Port, type SpecModel, type System, type TypeDecl, type TypeRef } from "@hexspec/lang";
import { BodyText, Button, Caption, Card, Chip, Header, HStack, SidebarEnd, Tab, TabLink, Tabs, TabsBar, TabsList, Title, VBody, VStack } from "@j13b/ui";
import { useState } from "react";
import { useSignalValue } from "../hooks/use_signal_value";
import type { Selection } from "../presenters/canvas_presenter";
import type { AppPresenter } from "../presenters/app_presenter";
import { CATEGORY_LABEL, EMISSION_PRIMITIVE } from "./categories";
import { resolveType, spanOfSelection, usagesOf } from "./type_links";

interface Props {
  app: AppPresenter;
  model: SpecModel;
  selection: Selection;
}

export function formatType(t: TypeRef): string {
  return `${t.ref ? "ref " : ""}${t.name}${t.args.length ? `<${t.args.map(formatType).join(", ")}>` : ""}${t.optional ? "?" : ""}`;
}

export function DetailPanel({ app, model, selection }: Props) {
  const width = useSignalValue(app.detailWidthBroadcast);
  const close = () => app.canvas.select(null);
  const span = spanOfSelection(model, selection);
  const onSource = span ? () => app.revealSource(span) : undefined;

  if (selection.kind === "actor") {
    const actor = model.actors.find((a) => a.name === selection.actor);
    if (!actor) return null;
    return (
      <Shell width={width} title={actor.name} kind="actor" onClose={close} onSource={onSource}>
        {actor.description && <BodyText>{actor.description}</BodyText>}
      </Shell>
    );
  }

  const system = model.systems.find((s) => s.name === selection.system);
  if (!system) return null;

  if (selection.kind === "port") {
    const port = system.ports.find((p) => p.name === selection.port);
    if (!port) return null;
    return (
      <Shell width={width} title={`${system.name}.${port.name}`} kind={`${port.direction} port`} onClose={close} onSource={onSource}>
        <PortCard app={app} model={model} system={system} port={port} expanded />
      </Shell>
    );
  }

  if (selection.kind === "member") {
    return (
      <Shell width={width} title={selection.name} kind={`${CATEGORY_LABEL[selection.category]} in ${system.name}`} onClose={close} onSource={onSource}>
        <MemberCard app={app} model={model} system={system} category={selection.category} name={selection.name} />
      </Shell>
    );
  }

  return <SystemDetail app={app} model={model} system={system} onClose={close} onSource={onSource} width={width} />;
}

function SourceButton({ onSource }: { onSource?: () => void }) {
  if (!onSource) return null;
  return (
    <Button hierarchy="tertiary" onClick={onSource} title="Edit this in the spec">
      ✎ Edit
    </Button>
  );
}

function Shell(props: { width: number; title: string; kind: string; onClose: () => void; onSource?: () => void; children: React.ReactNode }) {
  return (
    <SidebarEnd className="detail-panel" width={`${props.width}px`}>
      <Header>
        <VStack gap="2px" width="fill">
          <Caption>{props.kind}</Caption>
          <Title size="sm">{props.title}</Title>
        </VStack>
        <SourceButton onSource={props.onSource} />
        <Button hierarchy="tertiary" onClick={props.onClose} aria-label="Close details">
          ✕
        </Button>
      </Header>
      <VBody padding="16px" gap="12px" overflowY="auto">
        {props.children}
      </VBody>
    </SidebarEnd>
  );
}

// ─── System ──────────────────────────────────────────────────
function SystemDetail({ app, model, system, onClose, onSource, width }: { app: AppPresenter; model: SpecModel; system: System; onClose: () => void; onSource?: () => void; width: number }) {
  const [tab, setTab] = useState("overview");
  const methods = implementedMethods(system);
  const children = system.children.map((c) => model.systems.find((s) => s.name === c)).filter((s): s is System => s != null);
  const kind = system.external ? "external system" : children.length > 0 ? "orchestrator" : "system";
  const tabs = [
    { value: "overview", label: "Overview" },
    ...(children.length > 0 ? [{ value: "systems", label: `Systems ${children.length}` }] : []),
    { value: "data", label: `Data ${system.types.length}` },
    { value: "methods", label: `Methods ${methods.length}` },
    { value: "events", label: `Broadcasts ${system.emissions.length}` },
  ];
  return (
    <SidebarEnd className="detail-panel" width={`${width}px`}>
      <Header>
        <VStack gap="2px" width="fill">
          <Caption>{system.parent ? `${kind} in ${system.parent}` : kind}</Caption>
          <Title size="sm">{system.localName}</Title>
        </VStack>
        <SourceButton onSource={onSource} />
        <Button hierarchy="tertiary" onClick={onClose} aria-label="Close details">
          ✕
        </Button>
      </Header>
      <Tabs value={tab} onChange={setTab}>
        <TabsBar>
          <TabsList>
            {tabs.map((t) => (
              <TabLink key={t.value} value={t.value}>
                {t.label}
              </TabLink>
            ))}
          </TabsList>
        </TabsBar>
        <VBody padding="16px" gap="12px" overflowY="auto">
          <Tab value="overview">
            <VStack gap="12px">
              {system.description && <BodyText>{system.description}</BodyText>}
              <Caption>Ports</Caption>
              {system.ports.length === 0 && <Empty>No ports. Other systems cannot reach this one.</Empty>}
              {system.ports.map((p) => (
                <PortCard key={p.name} app={app} model={model} system={system} port={p} />
              ))}
            </VStack>
          </Tab>
          <Tab value="systems">
            <VStack gap="12px">
              {children.map((c) => (
                <SubsystemCard key={c.name} app={app} model={model} system={c} />
              ))}
            </VStack>
          </Tab>
          <Tab value="data">
            <VStack gap="12px">
              {system.types.length === 0 && <Empty>This system declares no data.</Empty>}
              {system.types.map((t) => (
                <TypeCard key={t.name} app={app} model={model} system={system} decl={t} />
              ))}
            </VStack>
          </Tab>
          <Tab value="methods">
            <VStack gap="12px">
              {methods.length === 0 && <Empty>No methods.</Empty>}
              {methods.map((m) => (
                <MethodCard key={m.name} app={app} model={model} system={system} method={m} />
              ))}
            </VStack>
          </Tab>
          <Tab value="events">
            <VStack gap="12px">
              {system.emissions.length === 0 && <Empty>This system broadcasts nothing.</Empty>}
              {system.emissions.map((e) => (
                <EmissionCard key={e.name} app={app} system={system} emission={e} />
              ))}
            </VStack>
          </Tab>
        </VBody>
      </Tabs>
    </SidebarEnd>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <Caption className="empty">{children}</Caption>;
}

function MemberCard({ app, model, system, category, name }: { app: AppPresenter; model: SpecModel; system: System; category: string; name: string }) {
  if (category === "system") {
    const child = model.systems.find((s) => s.name === `${system.name}.${name}`);
    return child ? <SubsystemCard app={app} model={model} system={child} /> : null;
  }
  if (category === "method") {
    const m = allMethods(system).find((x) => x.name === name);
    return m ? <MethodCard app={app} model={model} system={system} method={m} expanded /> : null;
  }
  if (category === "machine") {
    const index = model.machines.findIndex((x) => x.name === name);
    const machine = model.machines[index];
    if (!machine) return null;
    return (
      <Card padding="12px" gap="8px">
        {machine.description && <BodyText>{machine.description}</BodyText>}
        {machine.for && <Caption>tracks {machine.for}</Caption>}
        <div className="kv">
          {machine.transitions.map((t, i) => (
            <div key={i} className="kv-row">
              <code>
                {t.from} → {t.to}
              </code>
              <Caption>
                {t.on ? `on ${t.on}` : ""}
                {t.when ? ` when “${t.when}”` : ""}
              </Caption>
            </div>
          ))}
        </div>
      </Card>
    );
  }
  const decl = system.types.find((t) => t.name === name);
  if (decl) return <TypeCard app={app} model={model} system={system} decl={decl} expanded />;
  const emission = system.emissions.find((e) => e.name === name);
  if (emission) return <EmissionCard app={app} system={system} emission={emission} expanded />;
  return null;
}

// ─── Cards ───────────────────────────────────────────────────
/** A system nested in an orchestrator: a summary plus ways to drill in. */
function SubsystemCard({ app, model, system }: { app: AppPresenter; model: SpecModel; system: System }) {
  const counts = [
    [system.children.length, "systems"],
    [system.types.length, "data"],
    [implementedMethods(system).length, "methods"],
    [system.emissions.length, "broadcasts"],
  ].filter(([n]) => (n as number) > 0);
  return (
    <Card padding="12px" gap="8px" className="member-card member-system">
      <HStack gap="8px" vAlign="center">
        <Chip size="sm">{system.children.length > 0 ? "orchestrator" : "system"}</Chip>
        <code className="member-name">{system.localName}</code>
      </HStack>
      {system.description && <BodyText>{system.description}</BodyText>}
      {counts.length > 0 && <Caption>{counts.map(([n, l]) => `${n} ${l}`).join(" · ")}</Caption>}
      {system.ports.length > 0 && (
        <HStack gap="6px" allowFlow>
          {system.ports.map((p) => (
            <Chip key={p.name} size="sm" severity={p.direction === "inbound" ? "encouraged" : "cautious"}>
              {p.direction === "inbound" ? "→ " : ""}
              {p.name}
              {p.direction === "outbound" ? " →" : ""}
            </Chip>
          ))}
        </HStack>
      )}
    </Card>
  );
}

function Fields({ fields }: { fields: Field[] }) {
  if (fields.length === 0) return null;
  return (
    <div className="kv">
      {fields.map((f) => (
        <div key={f.name} className="kv-row">
          <code>
            {f.name}: <span className="type">{formatType(f.type)}</span>
          </code>
          {f.note && <Caption>{f.note}</Caption>}
        </div>
      ))}
    </div>
  );
}

function TypeCard({ app, model, system, decl, expanded }: { app: AppPresenter; model: SpecModel; system: System; decl: TypeDecl; expanded?: boolean }) {
  const usages = expanded ? usagesOf(model, decl) : [];
  return (
    <Card padding="12px" gap="8px" className={`member-card member-${decl.kind}`}>
      <HStack gap="8px" vAlign="center">
        <Chip size="sm">{decl.kind}</Chip>
        <code className="member-name">{decl.name}</code>
        <HStack width="fill" />
        <Button hierarchy="tertiary" onClick={() => app.revealSource(decl.span)} title="Show in source">
          {"</>"}
        </Button>
      </HStack>
      {decl.description && <BodyText>{decl.description}</BodyText>}
      {decl.kind === "data" && <FieldTable app={app} model={model} system={system} fields={decl.fields} />}
      {decl.kind === "enum" && (
        <table className="type-table">
          <thead>
            <tr>
              <th>Value</th>
              <th>Meaning</th>
            </tr>
          </thead>
          <tbody>
            {decl.values.map((v) => (
              <tr key={v.name}>
                <td>
                  <code>{v.name}</code>
                </td>
                <td>{v.description ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {usages.length > 0 && (
        <>
          <Caption>Used by</Caption>
          <HStack gap="6px" allowFlow>
            {usages.map((u) => (
              <Button key={u.label} hierarchy="secondary" onClick={() => app.canvas.select(u.selection)}>
                {u.label}
              </Button>
            ))}
          </HStack>
        </>
      )}
    </Card>
  );
}

/** Fields as a table; type names that resolve to declared data are links. */
function FieldTable({ app, model, system, fields }: { app: AppPresenter; model: SpecModel; system: System; fields: Field[] }) {
  if (fields.length === 0) return <Empty>No fields.</Empty>;
  return (
    <table className="type-table">
      <thead>
        <tr>
          <th>Field</th>
          <th>Type</th>
          <th>Req.</th>
          <th>Notes</th>
        </tr>
      </thead>
      <tbody>
        {fields.map((f) => (
          <tr key={f.name}>
            <td>
              <code>{f.name}</code>
              {f.key && (
                <span className="field-key" title="Identifies the record; refs point here">
                  key
                </span>
              )}
            </td>
            <td>
              <TypeLink app={app} model={model} system={system} type={f.type} />
            </td>
            <td className="req">{f.type.optional ? "" : "✓"}</td>
            <td>{f.note ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TypeLink({ app, model, system, type }: { app: AppPresenter; model: SpecModel; system: System; type: TypeRef }) {
  const resolved = resolveType(model, type.name, system);
  const name = resolved ? (
    <button
      type="button"
      className={`type-link member-${resolved.decl.kind}`}
      title={resolved.system ? `${resolved.system.name}.${resolved.decl.name}` : `shared ${resolved.decl.kind}`}
      onClick={() => {
        const owner = resolved.system;
        if (owner) app.canvas.select({ kind: "member", system: owner.name, category: resolved.decl.kind, name: resolved.decl.name });
        else app.revealSource(resolved.decl.span);
      }}
    >
      {type.name}
    </button>
  ) : (
    <span className="type">{type.name}</span>
  );
  return (
    <code>
      {type.ref && (
        <span className="ref-mark" title="Stored as an id pointing to this type">
          ref{" "}
        </span>
      )}
      {name}
      {type.args.length > 0 && (
        <>
          {"<"}
          {type.args.map((a, i) => (
            <span key={i}>
              {i > 0 && ", "}
              <TypeLink app={app} model={model} system={system} type={a} />
            </span>
          ))}
          {">"}
        </>
      )}
      {type.optional && "?"}
    </code>
  );
}

function signature(m: Method) {
  return `${m.name}(${m.params.map((p) => `${p.name}: ${formatType(p.type)}`).join(", ")})${m.returns ? ` → ${formatType(m.returns)}` : ""}`;
}

function MethodCard({ app, model, system, method, expanded }: { app: AppPresenter; model: SpecModel; system: System; method: Method; expanded?: boolean }) {
  const port = system.ports.find((p) => p.methods.includes(method));
  const behaviorIndex = model.behaviors.findIndex((b) => b.target === `${system.name}.${method.name}`);
  const selectEvent = (name: string) => {
    const [sys, ev] = name.includes(".") ? name.split(".") : [system.name, name];
    const target = model.systems.find((s) => s.name === sys);
    const e = target?.emissions.find((x) => x.name === ev);
    if (e) app.canvas.select({ kind: "member", system: sys, category: e.kind, name: ev });
  };
  return (
    <Card padding="12px" gap="8px" className="member-card member-method">
      <code className="signature">{signature(method)}</code>
      <Caption>{port ? `${port.direction} port ${port.name}` : "internal"}</Caption>
      {method.description && <BodyText>{method.description}</BodyText>}
      <Contract label="Requires" items={method.requires} />
      <Contract label="Ensures" items={method.ensures} />
      {method.triggers.length > 0 && (
        <ChipRow label="Triggered by">
          {method.triggers.map((t, i) =>
            t.kind === "schedule" ? (
              <Chip key={i} size="sm">
                ⏱ {t.rule}
              </Chip>
            ) : (
              <Chip key={i} size="sm" severity="suggested" className="link" onClick={() => selectEvent(t.event)}>
                ⚡ {t.event}
              </Chip>
            ),
          )}
        </ChipRow>
      )}
      {method.emits.length > 0 && (
        <ChipRow label="Emits">
          {method.emits.map((e) => (
            <Chip key={e} size="sm" severity="suggested" className="link" onClick={() => selectEvent(e)}>
              ⚡ {e}
            </Chip>
          ))}
        </ChipRow>
      )}
      {method.fails.length > 0 && (
        <ChipRow label="Fails with">
          {method.fails.map((f) => (
            <Chip key={f} size="sm" severity="dangerous">
              {f}
            </Chip>
          ))}
        </ChipRow>
      )}
    </Card>
  );
}

function Contract({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <VStack gap="4px">
      <Caption>{label}</Caption>
      <ul className="contract">
        {items.map((it, i) => (
          <li key={i}>{it}</li>
        ))}
      </ul>
    </VStack>
  );
}

function ChipRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <VStack gap="4px">
      <Caption>{label}</Caption>
      <HStack gap="6px" allowFlow>
        {children}
      </HStack>
    </VStack>
  );
}

function EmissionCard({ app, system, emission, expanded }: { app: AppPresenter; system: System; emission: Emission; expanded?: boolean }) {
  const prim = EMISSION_PRIMITIVE[emission.kind];
  const publishedBy = system.ports.filter((p) => p.publishes.includes(emission.name));
  return (
    <Card padding="12px" gap="8px" className={`member-card member-${emission.kind}`}>
      <HStack gap="8px" vAlign="center">
        <Chip size="sm">{CATEGORY_LABEL[emission.kind]}</Chip>
        <code className="member-name">
          {emission.name}
          {emission.type && <span className="type">: {formatType(emission.type)}</span>}
        </code>
      </HStack>
      {emission.description && <BodyText>{emission.description}</BodyText>}
      <Caption>
        <code>{prim.primitive}</code>
        {emission.strategy ? ` · ${emission.strategy} notification` : ""} — {prim.summary}
      </Caption>
      {emission.from && <Caption>derived from {emission.from.join(", ")}</Caption>}
      {emission.trigger && <Caption>runs on {emission.trigger.kind === "schedule" ? `schedule “${emission.trigger.rule}”` : emission.trigger.event}</Caption>}
      {emission.payload && <Fields fields={emission.payload} />}
      {(expanded || publishedBy.length > 0) && publishedBy.length > 0 && (
        <ChipRow label="Published through">
          {publishedBy.map((p) => (
            <Chip key={p.name} size="sm" className="link" onClick={() => app.canvas.select({ kind: "port", system: system.name, port: p.name })}>
              {p.name}
            </Chip>
          ))}
        </ChipRow>
      )}
    </Card>
  );
}

function PortCard({ app, model, system, port, expanded }: { app: AppPresenter; model: SpecModel; system: System; port: Port; expanded?: boolean }) {
  const ref = `${system.name}.${port.name}`;
  const links = model.connections.filter((c) => c.from === ref || c.to === ref);
  return (
    <Card padding="12px" gap="8px" className={`member-card port-card port-${port.direction}`}>
      <HStack gap="8px" vAlign="center">
        <Chip size="sm" severity={port.direction === "inbound" ? "encouraged" : "cautious"}>
          {port.direction}
        </Chip>
        <code className="member-name link" onClick={() => app.canvas.select({ kind: "port", system: system.name, port: port.name })}>
          {port.name}
        </code>
      </HStack>
      {port.description && <BodyText>{port.description}</BodyText>}
      {port.methods.length > 0 &&
        (expanded ? (
          port.methods.map((m) => <MethodCard key={m.name} app={app} model={model} system={system} method={m} />)
        ) : (
          <div className="kv">
            {port.methods.map((m) => (
              <code key={m.name} className="link" onClick={() => app.canvas.select({ kind: "member", system: system.name, category: "method", name: m.name })}>
                {signature(m)}
              </code>
            ))}
          </div>
        ))}
      {port.publishes.length > 0 && <Caption>publishes {port.publishes.join(", ")}</Caption>}
      {port.subscribes.length > 0 && <Caption>subscribes to {port.subscribes.join(", ")}</Caption>}
      {links.map((c, i) => {
        const other = c.from === ref ? c.to : c.from;
        return (
          <Caption key={i} className="link" onClick={() => app.canvas.focus(other.split(".")[0])}>
            {c.from === ref ? "→" : "←"} {c.kind === "event" ? "events" : "calls"} {c.from === ref ? "to" : "from"} {other}
          </Caption>
        );
      })}
    </Card>
  );
}


