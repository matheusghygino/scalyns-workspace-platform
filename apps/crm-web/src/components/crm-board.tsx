import { closestCenter, DndContext, DragEndEvent, DragOverlay, KeyboardCoordinateGetter, KeyboardSensor, MeasuringStrategy, MouseSensor, pointerWithin, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CSSProperties, memo, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BoardBucket, BoardEntity } from "./crm-board-model";

export interface CrmBoardColumn { id: string; name: string; color?: string | null }
interface BoardProps<T extends BoardEntity> {
  columns: CrmBoardColumn[];
  buckets: Record<string, BoardBucket<T>>;
  busy: Set<string>;
  errors: Record<string, string>;
  canMove: (item: T) => boolean;
  getColumn: (item: T) => string;
  getTitle: (item: T) => string;
  renderCard: (item: T) => ReactNode;
  onOpen: (id: string) => void;
  onMove: (id: string, columnId: string) => void;
  onLoadMore: (columnId: string) => void;
  /** The inline "move to stage" select is an accessibility fallback; boards with compact cards can hide it. */
  showMoveSelect?: boolean;
}

const keyboardCoordinates: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.code)) return undefined;
  event.preventDefault();
  const columns = context.droppableContainers.getEnabled().filter((container) => container.data.current?.kind === "column").map((container) => ({ id: container.id, rect: context.droppableRects.get(container.id) })).filter((column) => !!column.rect).sort((a, b) => a.rect!.left - b.rect!.left);
  const current = columns.findIndex((column) => column.id === context.over?.id);
  const direction = event.code === "ArrowLeft" || event.code === "ArrowUp" ? -1 : 1;
  const index = current < 0 ? (direction > 0 ? 0 : columns.length - 1) : Math.max(0, Math.min(columns.length - 1, current + direction));
  const rect = columns[index]?.rect;
  if (!rect || !context.collisionRect) return currentCoordinates;
  return { x: currentCoordinates.x + rect.left + rect.width / 2 - (context.collisionRect.left + context.collisionRect.width / 2), y: currentCoordinates.y + rect.top + 80 - context.collisionRect.top };
};

export function CrmBoard<T extends BoardEntity>(props: BoardProps<T>) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const showMoveSelect = props.showMoveSelect !== false;
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }));
  const entities = useMemo(() => new Map(Object.values(props.buckets).flatMap((bucket) => bucket.items).map((item) => [item.id, item])), [props.buckets]);
  const active = activeId ? entities.get(activeId) : undefined;
  const columnsKey = props.columns.map((column) => column.id).join(",");
  useEffect(() => { setActiveId(null); }, [columnsKey]);
  const onDragEnd = useCallback((event: DragEndEvent) => {
    setActiveId(null);
    if (!event.over) return;
    const id = String(event.active.id);
    const columnId = String(event.over.id);
    const item = entities.get(id);
    if (!item || props.busy.has(id) || !props.canMove(item) || !props.columns.some((column) => column.id === columnId) || props.getColumn(item) === columnId) return;
    props.onMove(id, columnId);
  }, [entities, props.busy, props.canMove, props.columns, props.getColumn, props.onMove]);
  return <DndContext sensors={sensors} autoScroll measuring={{ droppable: { strategy: MeasuringStrategy.Always } }} collisionDetection={(args) => { const hits = pointerWithin(args); return hits.length ? hits : closestCenter(args); }} onDragStart={(event) => setActiveId(String(event.active.id))} onDragCancel={() => setActiveId(null)} onDragEnd={onDragEnd} accessibility={{ screenReaderInstructions: { draggable: "Pressione espaço para iniciar. Use as setas para escolher uma coluna, espaço para soltar ou Escape para cancelar." } }}>
    <div className="flex min-w-0 gap-3 overflow-x-auto pb-3" aria-label="Quadro CRM">
      {props.columns.map((column) => <CrmColumn key={column.id} column={column} bucket={props.buckets[column.id]} busy={props.busy} errors={props.errors} canMove={props.canMove} getTitle={props.getTitle} renderCard={props.renderCard} onOpen={props.onOpen} onMove={props.onMove} onLoadMore={props.onLoadMore} columns={props.columns} showMoveSelect={showMoveSelect} />)}
    </div>
    <DragOverlay dropAnimation={null} zIndex={90}>{active ? <div className="w-72 rotate-1 rounded-lg border border-brand bg-surface-panel p-3 shadow-2xl"><p className="line-clamp-2 text-sm font-semibold">{props.getTitle(active)}</p><div className="mt-2">{props.renderCard(active)}</div></div> : null}</DragOverlay>
  </DndContext>;
}

function Column<T extends BoardEntity>(props: { column: CrmBoardColumn; bucket?: BoardBucket<T>; busy: Set<string>; errors: Record<string, string>; canMove: (item: T) => boolean; getTitle: (item: T) => string; renderCard: (item: T) => ReactNode; onOpen: (id: string) => void; onMove: (id: string, columnId: string) => void; onLoadMore: (columnId: string) => void; columns: CrmBoardColumn[]; showMoveSelect: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { setNodeRef, isOver } = useDroppable({ id: props.column.id, data: { kind: "column" } });
  const items = props.bucket?.items ?? [];
  const getItemKey = useCallback((index: number) => items[index]?.id ?? index, [items]);
  const virtual = useVirtualizer({ count: items.length, getScrollElement: () => scrollRef.current, estimateSize: () => 180, overscan: 4, getItemKey });
  const hasMore = !!props.bucket && props.bucket.offset < props.bucket.total;
  return <section ref={setNodeRef} aria-label={props.column.name} className={`flex h-[min(72dvh,780px)] min-h-[380px] w-72 shrink-0 flex-col rounded-panel border bg-surface-panel-muted ${isOver ? "border-brand ring-2 ring-brand" : "border-surface-border"}`}>
    <header className="flex items-center justify-between gap-2 border-b border-surface-border px-3 py-2.5">
      <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-text-primary"><span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: props.column.color ?? "#94a3b8" }} /><span className="truncate">{props.column.name}</span></h3>
      <span className="rounded-md border border-surface-border bg-surface-panel px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-text-muted">{props.bucket?.loaded ? props.bucket.total : "…"}</span>
    </header>
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2" tabIndex={0} aria-label={`Cards em ${props.column.name}`} aria-busy={props.bucket?.loading}>
      {!props.bucket?.loaded && props.bucket?.loading ? <p className="p-3 text-sm text-text-muted" role="status">Carregando…</p> : null}
      {props.bucket?.loaded && !items.length ? <p className="rounded-lg border border-dashed border-surface-border p-4 text-center text-xs text-text-muted">Nenhum card nesta coluna.</p> : null}
      <div style={{ height: virtual.getTotalSize(), position: "relative", width: "100%" }}>{virtual.getVirtualItems().map((row) => {
        const item = items[row.index]!;
        return <div key={row.key} ref={virtual.measureElement} data-index={row.index} style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${row.start}px)`, paddingBottom: 8 }}><CrmCard item={item} columnId={props.column.id} title={props.getTitle(item)} canMove={props.canMove(item)} busy={props.busy.has(item.id)} error={props.errors[item.id]} showMoveSelect={props.showMoveSelect} onMove={props.onMove} onOpen={props.onOpen} columns={props.columns}>{props.renderCard(item)}</CrmCard></div>;
      })}</div>
    </div>
    {props.bucket?.error ? <div role="alert" className="border-t border-surface-border p-3 text-xs text-red-600">{props.bucket.error}<button type="button" className="mt-2 block underline" onClick={() => props.onLoadMore(props.column.id)}>Tentar novamente</button></div> : null}
    {hasMore ? <button type="button" className="border-t border-surface-border bg-surface-panel px-3 py-3 text-sm font-medium text-brand disabled:opacity-50" disabled={props.bucket?.loading} onClick={() => props.onLoadMore(props.column.id)}>{props.bucket?.loading ? "Carregando…" : `Carregar mais (${items.length} de ${props.bucket?.total})`}</button> : null}
  </section>;
}
const CrmColumn = memo(Column) as typeof Column;

function Card<T extends BoardEntity>(props: { item: T; title: string; columnId: string; children: ReactNode; busy: boolean; error?: string; canMove: boolean; columns: CrmBoardColumn[]; showMoveSelect: boolean; onOpen: (id: string) => void; onMove: (id: string, columnId: string) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: props.item.id, disabled: !props.canMove || props.busy });
  const style: CSSProperties = { opacity: isDragging ? 0.4 : 1 };
  return <article ref={setNodeRef} style={style} aria-busy={props.busy} className="group rounded-lg border border-surface-border bg-surface-panel p-3.5 shadow-sm transition-colors hover:border-surface-border-strong">
    <div className="flex items-start gap-2"><button type="button" className="line-clamp-2 min-w-0 flex-1 break-words text-left text-sm font-semibold leading-5 text-text-primary hover:underline" onClick={() => props.onOpen(props.item.id)}>{props.title}</button>{props.canMove ? <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Arrastar ${props.title}`} disabled={props.busy} className="shrink-0 touch-none rounded-md p-1 text-text-subtle opacity-60 transition hover:bg-surface-panel-muted hover:text-text-muted hover:opacity-100 disabled:opacity-30">⠿</button> : null}</div>
    <div className="mt-2.5">{props.children}</div>
    {props.canMove && props.showMoveSelect ? <label className="mt-3 block border-t border-surface-border pt-2 text-xs text-text-muted">Mover para<select className="mt-1 w-full rounded border border-surface-border bg-surface-panel p-1.5 text-xs text-text-primary" aria-label={`Mover ${props.title} para`} value={props.columnId} disabled={props.busy} onChange={(event) => { if (event.target.value !== props.columnId) props.onMove(props.item.id, event.target.value); }}>{props.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}</select></label> : null}
    {props.busy ? <p role="status" className="mt-2 text-xs text-brand">Salvando…</p> : null}{props.error ? <p role="alert" className="mt-2 text-xs text-red-600">{props.error}</p> : null}
  </article>;
}
export const CrmCard = memo(Card) as typeof Card;

export function CrmVirtualList<T extends BoardEntity>(props: { items: T[]; renderItem: (item: T) => ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({ count: props.items.length, getScrollElement: () => ref.current, estimateSize: () => 100, overscan: 6, getItemKey: (index) => props.items[index]!.id });
  return <div ref={ref} className="max-h-[70dvh] overflow-auto rounded-panel border border-surface-border bg-surface-panel" tabIndex={0} aria-label={props.label}><div style={{ height: virtual.getTotalSize(), position: "relative" }}>{virtual.getVirtualItems().map((row) => <div key={row.key} data-index={row.index} ref={virtual.measureElement} className="absolute left-0 top-0 w-full border-b p-4" style={{ transform: `translateY(${row.start}px)` }}>{props.renderItem(props.items[row.index]!)}</div>)}</div></div>;
}
