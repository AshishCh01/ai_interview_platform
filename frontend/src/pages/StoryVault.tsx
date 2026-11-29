import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { AppShell } from '@/components/layout/AppShell';
import { EmptyState, PageHeader, StatusBadge } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { authFetch, extractApiError } from '@/services/api';

export interface BehavioralStoryItem {
  id: string;
  title: string;
  competency: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  impact_metrics: string;
  tags: string[];
  created_at: string | null;
  updated_at: string | null;
}

const COMPETENCIES = [
  'Leadership',
  'Ownership',
  'Conflict Resolution',
  'Failure & Learning',
  'Customer Obsession',
  'Technical Trade-off',
  'Mentorship',
  'Bias for Action',
  'Cross-Team Collaboration',
  'General',
];

const EMPTY_FORM = {
  title: '',
  competency: 'Ownership',
  situation: '',
  task: '',
  action: '',
  result: '',
  impact_metrics: '',
  tagsInput: '',
};

export default function StoryVault() {
  const [stories, setStories] = useState<BehavioralStoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [filterCompetency, setFilterCompetency] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadStories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/stories');
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.stories)) {
        setStories(data.stories);
      } else {
        toast.error(extractApiError(data, 'Could not load STAR stories.'));
      }
    } catch {
      toast.error('Network error while loading STAR stories.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStories();
  }, [loadStories]);

  const filteredStories = useMemo(() => {
    return stories.filter((s) => {
      if (filterCompetency !== 'All' && s.competency !== filterCompetency) return false;
      if (searchQuery.trim()) {
        const needle = searchQuery.trim().toLowerCase();
        const blob = [
          s.title,
          s.competency,
          s.situation,
          s.task,
          s.action,
          s.result,
          s.impact_metrics,
          ...(s.tags || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!blob.includes(needle)) return false;
      }
      return true;
    });
  }, [stories, filterCompetency, searchQuery]);

  const coveredCompetencies = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of stories) {
      counts[s.competency] = (counts[s.competency] || 0) + 1;
    }
    return counts;
  }, [stories]);

  const openCreateForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEditForm = (story: BehavioralStoryItem) => {
    setEditingId(story.id);
    setForm({
      title: story.title,
      competency: story.competency || 'General',
      situation: story.situation || '',
      task: story.task || '',
      action: story.action || '',
      result: story.result || '',
      impact_metrics: story.impact_metrics || '',
      tagsInput: (story.tags || []).join(', '),
    });
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.title.trim().length < 2) {
      toast.error('Please enter a short story title (at least 2 characters).');
      return;
    }

    setSaving(true);
    const payload = {
      title: form.title.trim(),
      competency: form.competency,
      situation: form.situation.trim(),
      task: form.task.trim(),
      action: form.action.trim(),
      result: form.result.trim(),
      impact_metrics: form.impact_metrics.trim() || null,
      tags: form.tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    };

    try {
      const url = editingId ? `/stories/${editingId}` : '/stories';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(extractApiError(data, 'Could not save STAR story.'));
        return;
      }
      if (editingId) {
        setStories((prev) => prev.map((s) => (s.id === editingId ? data : s)));
        toast.success('Updated STAR story');
      } else {
        setStories((prev) => [data, ...prev]);
        toast.success('Saved new STAR story to your vault');
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch {
      toast.error('Network error while saving STAR story.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await authFetch(`/stories/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        toast.error('Failed to delete story.');
        return;
      }
      setStories((prev) => prev.filter((s) => s.id !== id));
      toast.success('Story removed from vault');
    } catch {
      toast.error('Network error while deleting story.');
    }
  };

  return (
    <AppShell pageTitle="Story Vault">
      <div className="space-y-6">
        <PageHeader
          title="Behavioral STAR Story Vault"
          description="Prepare and organize Situation–Task–Action–Result stories with measurable impact metrics. Available as a quick-reference drawer during live Behavioral Mock Interviews."
          breadcrumbs={[
            { label: 'Dashboard', to: '/dashboard' },
            { label: 'Story Vault' },
          ]}
          actions={
            <Button size="sm" onClick={openCreateForm}>
              <Plus className="size-4" />
              New STAR Story
            </Button>
          }
        />

        {/* Competency Matrix Summary */}
        <Card className="shadow-none">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              Competency Coverage ({Object.keys(coveredCompetencies).length}/{COMPETENCIES.length - 1} core competencies covered)
            </CardTitle>
            <CardDescription className="text-xs">
              Click any competency pill to filter your vault or start drafting missing areas before behavioral rounds.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={filterCompetency === 'All' ? 'default' : 'outline'}
              className="h-7 text-xs"
              onClick={() => setFilterCompetency('All')}
            >
              All ({stories.length})
            </Button>
            {COMPETENCIES.map((comp) => {
              const count = coveredCompetencies[comp] || 0;
              return (
                <Button
                  key={comp}
                  size="sm"
                  variant={filterCompetency === comp ? 'default' : 'outline'}
                  className="h-7 text-xs gap-1.5"
                  onClick={() => setFilterCompetency(comp)}
                >
                  {count > 0 && <CheckCircle2 className="size-3 text-success" />}
                  {comp}
                  <span className="opacity-70">({count})</span>
                </Button>
              );
            })}
          </CardContent>
        </Card>

        {/* Create / Edit Modal Card */}
        {showForm && (
          <Card className="border-primary/40 shadow-sm">
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">
                  {editingId ? 'Edit STAR Story' : 'Add STAR Story'}
                </CardTitle>
                <CardDescription className="text-xs">
                  Keep Action focused on what you personally drove, and quantify the Result.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                }}
              >
                <X className="size-4" />
              </Button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2 space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Story Title *</label>
                    <Input
                      required
                      value={form.title}
                      onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                      placeholder="e.g. Zero-downtime Redis cache migration under Black Friday load"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Competency</label>
                    <Select
                      value={form.competency}
                      onValueChange={(val) => setForm((f) => ({ ...f, competency: val }))}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {COMPETENCIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Situation</label>
                    <Textarea
                      rows={3}
                      value={form.situation}
                      onChange={(e) => setForm((f) => ({ ...f, situation: e.target.value }))}
                      placeholder="Context, team size, constraints, stakes..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Task</label>
                    <Textarea
                      rows={3}
                      value={form.task}
                      onChange={(e) => setForm((f) => ({ ...f, task: e.target.value }))}
                      placeholder="Your specific ownership and success criteria..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Action (Your concrete steps)</label>
                    <Textarea
                      rows={3}
                      value={form.action}
                      onChange={(e) => setForm((f) => ({ ...f, action: e.target.value }))}
                      placeholder="Trade-offs you evaluated, how you aligned stakeholders, execution steps..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Result & Reflection</label>
                    <Textarea
                      rows={3}
                      value={form.result}
                      onChange={(e) => setForm((f) => ({ ...f, result: e.target.value }))}
                      placeholder="Measurable outcome and what you'd carry forward..."
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Impact Metrics (Headline)</label>
                    <Input
                      value={form.impact_metrics}
                      onChange={(e) => setForm((f) => ({ ...f, impact_metrics: e.target.value }))}
                      placeholder="e.g. Cut p99 latency by 42% and saved \$3.2k/mo"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Tags (comma-separated)</label>
                    <Input
                      value={form.tagsInput}
                      onChange={(e) => setForm((f) => ({ ...f, tagsInput: e.target.value }))}
                      placeholder="e.g. caching, incident, amazon-lp"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowForm(false);
                      setEditingId(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={saving}>
                    {saving && <Loader2 className="size-4 animate-spin" />}
                    {editingId ? 'Save Changes' : 'Save Story'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Search */}
        <div className="flex items-center gap-2 max-w-md">
          <div className="relative flex-1">
            <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search titles, actions, metrics, tags..."
              className="pl-9"
            />
          </div>
        </div>

        {/* Stories Grid */}
        {loading ? (
          <div className="flex items-center justify-center py-12 text-sm text-muted-foreground gap-2">
            <Loader2 className="size-4 animate-spin" />
            Loading your STAR stories…
          </div>
        ) : filteredStories.length === 0 ? (
          <EmptyState
            icon={BookMarked}
            title={stories.length === 0 ? 'Your STAR Story Vault is empty' : 'No stories match this filter'}
            description={
              stories.length === 0
                ? 'Capture 4–6 structured behavioral stories once and pull them up inside live behavioral mock interviews.'
                : 'Clear your competency or search filter to view all saved stories.'
            }
            action={
              stories.length === 0 ? (
                <Button size="sm" onClick={openCreateForm}>
                  <Plus className="size-4" />
                  Create First STAR Story
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setFilterCompetency('All');
                    setSearchQuery('');
                  }}
                >
                  Reset Filters
                </Button>
              )
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredStories.map((story) => (
              <Card key={story.id} className="shadow-none flex flex-col">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <StatusBadge tone="accent">{story.competency}</StatusBadge>
                      <CardTitle className="text-base pt-1">{story.title}</CardTitle>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Edit story"
                        onClick={() => openEditForm(story)}
                      >
                        <Edit3 className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete story"
                        className="text-destructive"
                        onClick={() => handleDelete(story.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                  {story.impact_metrics && (
                    <p className="text-xs font-medium text-success pt-0.5">
                      Impact: {story.impact_metrics}
                    </p>
                  )}
                </CardHeader>

                <CardContent className="space-y-2.5 text-xs flex-1">
                  {story.situation && (
                    <div>
                      <span className="font-semibold text-foreground">S · Situation: </span>
                      <span className="text-muted-foreground">{story.situation}</span>
                    </div>
                  )}
                  {story.task && (
                    <div>
                      <span className="font-semibold text-foreground">T · Task: </span>
                      <span className="text-muted-foreground">{story.task}</span>
                    </div>
                  )}
                  {story.action && (
                    <div>
                      <span className="font-semibold text-foreground">A · Action: </span>
                      <span className="text-muted-foreground">{story.action}</span>
                    </div>
                  )}
                  {story.result && (
                    <div>
                      <span className="font-semibold text-foreground">R · Result: </span>
                      <span className="text-muted-foreground">{story.result}</span>
                    </div>
                  )}

                  {story.tags && story.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {story.tags.map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[11px] text-muted-foreground"
                        >
                          <Tag className="size-2.5" />
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
