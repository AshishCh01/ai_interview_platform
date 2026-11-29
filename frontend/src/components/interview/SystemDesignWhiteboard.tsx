import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Database,
  Globe,
  HardDrive,
  Layers,
  Link2,
  Plus,
  Send,
  Server,
  Trash2,
  Zap,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { cn } from '@/lib/utils';

export interface DiagramNode {
  id: string;
  type: string;
  label: string;
  x: number;
  y: number;
}

export interface DiagramEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface DiagramSnapshot {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  summary: string;
}

interface PaletteItem {
  type: string;
  label: string;
  color: string;
  icon: typeof Server;
}

const PALETTE: PaletteItem[] = [
  { type: 'client', label: 'Client / Web', color: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300', icon: Globe },
  { type: 'gateway', label: 'API Gateway', color: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300', icon: Layers },
  { type: 'service', label: 'Microservice', color: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', icon: Server },
  { type: 'cache', label: 'Redis Cache', color: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300', icon: Zap },
  { type: 'database', label: 'SQL / NoSQL DB', color: 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300', icon: Database },
  { type: 'queue', label: 'Message Queue', color: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300', icon: Cpu },
  { type: 'storage', label: 'Object Store / CDN', color: 'border-teal-500/40 bg-teal-500/10 text-teal-700 dark:text-teal-300', icon: HardDrive },
];

const INITIAL_NODES: DiagramNode[] = [
  { id: 'n1', type: 'client', label: 'Client App', x: 30, y: 110 },
  { id: 'n2', type: 'gateway', label: 'API Gateway', x: 200, y: 110 },
  { id: 'n3', type: 'service', label: 'Core Service', x: 375, y: 65 },
  { id: 'n4', type: 'database', label: 'Primary DB', x: 375, y: 175 },
];

const INITIAL_EDGES: DiagramEdge[] = [
  { id: 'e1', from: 'n1', to: 'n2', label: 'HTTPS' },
  { id: 'e2', from: 'n2', to: 'n3', label: 'gRPC / REST' },
  { id: 'e3', from: 'n3', to: 'n4', label: 'Read/Write' },
];

interface SystemDesignWhiteboardProps {
  onChange?: (snapshot: DiagramSnapshot) => void;
  onSendSnapshot?: (snapshot: DiagramSnapshot) => void;
  disabled?: boolean;
}

export function SystemDesignWhiteboard({
  onChange,
  onSendSnapshot,
  disabled = false,
}: SystemDesignWhiteboardProps) {
  const [nodes, setNodes] = useState<DiagramNode[]>(INITIAL_NODES);
  const [edges, setEdges] = useState<DiagramEdge[]>(INITIAL_EDGES);
  const [summary, setSummary] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectMode, setConnectMode] = useState(false);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [edgeLabelDraft, setEdgeLabelDraft] = useState('HTTPS / Async');

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);

  const snapshot: DiagramSnapshot = useMemo(
    () => ({ nodes, edges, summary }),
    [nodes, edges, summary],
  );

  useEffect(() => {
    onChange?.(snapshot);
  }, [snapshot, onChange]);

  const addNode = (item: PaletteItem) => {
    const id = `n_${Date.now().toString(36)}_${Math.floor(Math.random() * 100)}`;
    const col = nodes.length % 3;
    const row = Math.floor(nodes.length / 3) % 3;
    const nextNode: DiagramNode = {
      id,
      type: item.type,
      label: item.label,
      x: 40 + col * 170,
      y: 35 + row * 95,
    };
    setNodes((prev) => [...prev, nextNode]);
    setSelectedNodeId(id);
  };

  const handleNodeMouseDown = (e: React.MouseEvent, node: DiagramNode) => {
    e.stopPropagation();
    if (connectMode) {
      if (!connectFromId) {
        setConnectFromId(node.id);
      } else if (connectFromId !== node.id) {
        const edgeId = `e_${Date.now().toString(36)}`;
        setEdges((prev) => [
          ...prev,
          { id: edgeId, from: connectFromId, to: node.id, label: edgeLabelDraft.trim() || undefined },
        ]);
        setConnectFromId(null);
        setConnectMode(false);
      } else {
        setConnectFromId(null);
      }
      return;
    }

    setSelectedNodeId(node.id);
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      id: node.id,
      offsetX: e.clientX - rect.left - node.x,
      offsetY: e.clientY - rect.top - node.y,
    };
  };

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragRef.current || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const { id, offsetX, offsetY } = dragRef.current;
    const nx = Math.max(8, Math.min(rect.width - 148, Math.round(e.clientX - rect.left - offsetX)));
    const ny = Math.max(8, Math.min(rect.height - 52, Math.round(e.clientY - rect.top - offsetY)));
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, x: nx, y: ny } : n)));
  }, []);

  const handleMouseUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId],
  );

  const deleteSelectedNode = () => {
    if (!selectedNodeId) return;
    setNodes((prev) => prev.filter((n) => n.id !== selectedNodeId));
    setEdges((prev) => prev.filter((e) => e.from !== selectedNodeId && e.to !== selectedNodeId));
    setSelectedNodeId(null);
  };

  const nodeMap = useMemo(() => {
    const map = new Map<string, DiagramNode>();
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [nodes]);

  return (
    <div className="rounded-xl border border-border bg-card flex flex-col h-full min-h-[460px] overflow-hidden">
      <div className="px-3.5 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-muted/20">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-foreground">Architecture Whiteboard</span>
          <StatusBadge tone="neutral">
            {nodes.length} nodes · {edges.length} links
          </StatusBadge>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={connectMode ? 'default' : 'outline'}
            className="h-7 px-2.5 text-xs"
            onClick={() => {
              setConnectMode((m) => !m);
              setConnectFromId(null);
            }}
          >
            <Link2 className="size-3.5" />
            {connectMode ? (connectFromId ? 'Pick Target' : 'Pick Source') : 'Connect'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => {
              setNodes(INITIAL_NODES);
              setEdges(INITIAL_EDGES);
              setSelectedNodeId(null);
              setConnectFromId(null);
            }}
          >
            Reset
          </Button>
          {onSendSnapshot && (
            <Button
              type="button"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={disabled || nodes.length === 0}
              onClick={() => onSendSnapshot(snapshot)}
            >
              <Send className="size-3.5" />
              Send Diagram Snapshot
            </Button>
          )}
        </div>
      </div>

      {/* Component Palette */}
      <div className="px-3 py-2 border-b border-border/70 flex flex-wrap items-center gap-1.5 bg-background">
        {PALETTE.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.type}
              type="button"
              onClick={() => addNode(item)}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 hover:bg-muted px-2 py-1 text-[11px] font-medium text-foreground transition-colors"
            >
              <Plus className="size-3 text-primary" />
              <Icon className="size-3" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Interactive Canvas */}
      <div
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={() => setSelectedNodeId(null)}
        className="relative flex-1 min-h-[260px] bg-[radial-gradient(hsl(var(--border))_1px,transparent_1px)] [background-size:16px_16px] overflow-hidden select-none"
      >
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          <defs>
            <marker
              id="sd-arrow"
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 8 3.5, 0 7" className="fill-primary/70" />
            </marker>
          </defs>
          {edges.map((edge) => {
            const fromNode = nodeMap.get(edge.from);
            const toNode = nodeMap.get(edge.to);
            if (!fromNode || !toNode) return null;
            const x1 = fromNode.x + 70;
            const y1 = fromNode.y + 22;
            const x2 = toNode.x + 70;
            const y2 = toNode.y + 22;
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            return (
              <g key={edge.id}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="currentColor"
                  strokeWidth="1.75"
                  className="text-primary/65"
                  markerEnd="url(#sd-arrow)"
                />
                {edge.label && (
                  <text
                    x={mx}
                    y={my - 5}
                    textAnchor="middle"
                    className="fill-muted-foreground text-[10px] font-medium"
                  >
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {nodes.map((node) => {
          const paletteMeta = PALETTE.find((p) => p.type === node.type) || PALETTE[2];
          const Icon = paletteMeta.icon;
          const isSelected = selectedNodeId === node.id;
          const isConnectSource = connectFromId === node.id;
          return (
            <div
              key={node.id}
              onMouseDown={(e) => handleNodeMouseDown(e, node)}
              style={{ left: node.x, top: node.y }}
              className={cn(
                'absolute w-[140px] rounded-lg border px-2.5 py-2 shadow-sm cursor-grab active:cursor-grabbing transition-shadow bg-card',
                paletteMeta.color,
                isSelected && 'ring-2 ring-primary shadow-md',
                isConnectSource && 'ring-2 ring-amber-500 animate-pulse',
              )}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold truncate">
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{node.label}</span>
              </div>
              <p className="text-[10px] opacity-75 uppercase tracking-wider mt-0.5">{node.type}</p>
            </div>
          );
        })}
      </div>

      {/* Node Editor + Design Notes */}
      <div className="border-t border-border p-3 space-y-2.5 bg-muted/15 text-xs">
        {connectMode && (
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground shrink-0">Link protocol:</span>
            <Input
              value={edgeLabelDraft}
              onChange={(e) => setEdgeLabelDraft(e.target.value)}
              placeholder="e.g. HTTPS, Kafka, Read Replica"
              className="h-7 text-xs"
            />
          </div>
        )}

        {selectedNode ? (
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground shrink-0">Rename node:</span>
            <Input
              value={selectedNode.label}
              onChange={(e) =>
                setNodes((prev) =>
                  prev.map((n) => (n.id === selectedNode.id ? { ...n, label: e.target.value } : n)),
                )
              }
              className="h-7 text-xs flex-1"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-destructive"
              onClick={deleteSelectedNode}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ) : edges.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">Connections:</span>
            {edges.slice(-4).map((edge) => (
              <span
                key={edge.id}
                className="inline-flex items-center gap-1 rounded bg-background border border-border px-1.5 py-0.5 text-[11px]"
              >
                {nodeMap.get(edge.from)?.label || edge.from}
                <ArrowRight className="size-2.5 text-muted-foreground" />
                {nodeMap.get(edge.to)?.label || edge.to}
                <button
                  type="button"
                  aria-label="Remove connection"
                  className="text-muted-foreground hover:text-destructive ml-0.5"
                  onClick={() => setEdges((prev) => prev.filter((item) => item.id !== edge.id))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <Input
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Architecture notes / QPS estimates / consistency & partitioning trade-offs..."
          className="h-8 text-xs bg-background"
        />
      </div>
    </div>
  );
}
