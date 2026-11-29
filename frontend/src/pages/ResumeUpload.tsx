import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Upload,
  FileText,
  Trash2,
  ArrowRight,
  Loader2,
  BarChart2,
  Award,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch, authFetchFormData, extractApiError } from '@/services/api';
import { AppShell } from '@/components/layout/AppShell';
import {
  PageHeader,
  MetricCard,
  EmptyState,
  ErrorState,
  CardGridSkeleton,
  TableSkeleton,
  StatusBadge,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface ResumeItem {
  id: string;
  original_filename: string;
  file_size: number;
  version: number;
  has_analysis: boolean;
  overall_score?: number | null;
  created_at: string;
}

interface ResumeAnalytics {
  total_resumes: number;
  total_analyses: number;
  best_score: number;
  avg_score: number;
  latest_scores: {
    overall: number | null;
    ats: number | null;
    technical: number | null;
    project: number | null;
    communication: number | null;
  } | null;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function scoreTone(score: number): 'success' | 'warning' | 'danger' {
  if (score >= 75) return 'success';
  if (score >= 50) return 'warning';
  return 'danger';
}

export default function ResumeUpload() {
  const [resumes, setResumes] = useState<ResumeItem[]>([]);
  const [analytics, setAnalytics] = useState<ResumeAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResumeItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const navigate = useNavigate();

  const fetchData = useCallback(async () => {
    setLoadError('');
    try {
      const [listRes, statsRes] = await Promise.all([
        authFetch('/resume/list'),
        authFetch('/resume/analytics/summary'),
      ]);
      if (!listRes.ok && !statsRes.ok) {
        throw new Error('Could not load resume data from server.');
      }
      const [listData, statsData] = await Promise.all([
        listRes.ok ? listRes.json() : [],
        statsRes.ok ? statsRes.json() : null,
      ]);
      setResumes(Array.isArray(listData) ? listData : []);
      setAnalytics(statsData);
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load resumes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleUpload = async (file?: File) => {
    if (!file) return;
    setUploadError('');

    if (!file.name.toLowerCase().endsWith('.pdf') && !file.name.toLowerCase().endsWith('.docx')) {
      setUploadError('Only PDF and DOCX files are accepted.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('File too large. Maximum allowed size is 5 MB.');
      return;
    }

    setUploading(true);
    setUploadProgress(15);
    const interval = setInterval(() => {
      setUploadProgress((p) => Math.min(p + 12, 88));
    }, 220);

    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await authFetchFormData('/resume/upload', fd);
      clearInterval(interval);

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(extractApiError(errData, `Upload failed (${res.status})`));
      }

      setUploadProgress(100);
      toast.success(`Uploaded "${file.name}"`);
      await fetchData();
    } catch (err: any) {
      clearInterval(interval);
      setUploadError(err?.message || 'Upload failed.');
    } finally {
      setTimeout(() => {
        setUploading(false);
        setUploadProgress(0);
      }, 350);
    }
  };

  const handleAnalyze = async (id: string) => {
    setAnalyzingId(id);
    setUploadError('');
    try {
      const res = await authFetch(`/resume/${id}/analyze`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(extractApiError(errData, `Analysis failed (${res.status})`));
      }
      toast.success('Resume analysis complete');
      navigate(`/resume/${id}/analysis`);
    } catch (err: any) {
      setUploadError(err?.message || 'Analysis failed.');
    } finally {
      setAnalyzingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/resume/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete resume.');
      toast.success(`Deleted "${deleteTarget.original_filename}"`);
      setDeleteTarget(null);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Could not delete resume.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell pageTitle="Resume">
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: 'Workspace', to: '/dashboard' }, { label: 'Resume' }]}
          title="Resume Analyzer & Optimizer"
          description="Upload PDF or DOCX resumes (up to 5 MB), inspect ATS and skill-gap scores, and generate company-tailored PDFs."
          actions={
            <Button size="sm" onClick={() => !uploading && fileRef.current?.click()} disabled={uploading}>
              <Upload className="size-3.5" />
              Upload Resume
            </Button>
          }
        />

        {loadError && <ErrorState message={loadError} onRetry={fetchData} />}
        {uploadError && <ErrorState title="Upload / Analysis error" message={uploadError} />}

        {loading ? (
          <div className="space-y-6">
            <CardGridSkeleton count={4} />
            <TableSkeleton rows={3} />
          </div>
        ) : (
          <>
            {/* Summary Metrics */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="Uploaded Resumes"
                value={analytics?.total_resumes ?? resumes.length}
                icon={FileText}
                tone="accent"
              />
              <MetricCard
                label="Analyses Run"
                value={analytics?.total_analyses ?? 0}
                icon={BarChart2}
              />
              <MetricCard
                label="Best Overall Score"
                value={analytics?.best_score ? `${Math.round(analytics.best_score)}/100` : '—'}
                icon={Award}
                tone={analytics?.best_score && analytics.best_score >= 75 ? 'success' : 'default'}
              />
              <MetricCard
                label="Average Score"
                value={analytics?.avg_score ? `${analytics.avg_score}/100` : '—'}
                icon={Sparkles}
              />
            </section>

            {/* Upload Dropzone */}
            <Card className="shadow-none">
              <CardContent className="p-0">
                <div
                  id="resume-upload-zone"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
                      e.preventDefault();
                      fileRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    handleUpload(e.dataTransfer.files?.[0]);
                  }}
                  onClick={() => !uploading && fileRef.current?.click()}
                  className={cn(
                    'rounded-xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    dragOver
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:border-primary/50 hover:bg-muted/30',
                  )}
                >
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="hidden"
                    onChange={(e) => {
                      handleUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />

                  {uploading ? (
                    <div className="max-w-xs mx-auto space-y-3">
                      <div className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
                        <Loader2 className="size-4 animate-spin text-primary" />
                        <span>Uploading and parsing resume…</span>
                      </div>
                      <Progress value={uploadProgress} aria-label="Resume upload progress" />
                      <p className="text-xs font-mono tabular-nums text-muted-foreground">
                        {Math.round(uploadProgress)}%
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="size-10 rounded-lg border border-border bg-muted mx-auto flex items-center justify-center text-muted-foreground">
                        <Upload className="size-4" />
                      </div>
                      <p className="text-sm font-medium text-foreground">
                        Drop a PDF or DOCX resume here, or click to browse
                      </p>
                      <p className="text-xs text-muted-foreground">
                        PDF or DOCX · Maximum file size 5 MB
                      </p>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Latest Scores Strip */}
            {analytics?.latest_scores && (
              <Card className="shadow-none">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium">Latest Resume Score Breakdown</CardTitle>
                  <CardDescription className="text-xs">
                    Most recent evaluated resume across core dimensions
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 sm:grid-cols-5 gap-4">
                  {[
                    { label: 'Overall', val: analytics.latest_scores.overall },
                    { label: 'ATS', val: analytics.latest_scores.ats },
                    { label: 'Technical', val: analytics.latest_scores.technical },
                    { label: 'Projects', val: analytics.latest_scores.project },
                    { label: 'Communication', val: analytics.latest_scores.communication },
                  ].map((item) => (
                    <div key={item.label} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">{item.label}</span>
                        <span className="font-mono tabular-nums font-medium">
                          {item.val != null ? Math.round(item.val) : '—'}
                        </span>
                      </div>
                      <Progress value={item.val ?? 0} aria-label={`${item.label} score`} />
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {/* Version List */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  Resume Versions ({resumes.length})
                </h2>
              </div>

              {resumes.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No resumes uploaded yet"
                  description="Upload a PDF or DOCX resume above to unlock ATS scoring, resume-grounded interview questions, and company-specific optimization."
                  action={
                    <Button size="sm" onClick={() => fileRef.current?.click()}>
                      <Upload className="size-3.5" />
                      Upload Resume
                    </Button>
                  }
                />
              ) : (
                <div className="rounded-lg border border-border bg-card overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>File</TableHead>
                        <TableHead>Version</TableHead>
                        <TableHead>Size</TableHead>
                        <TableHead>Uploaded</TableHead>
                        <TableHead>Score</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {resumes.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium max-w-[240px] truncate">
                            {r.original_filename}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            v{r.version}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {formatSize(r.file_size)}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {new Date(r.created_at).toLocaleDateString()}
                          </TableCell>
                          <TableCell>
                            {r.has_analysis && r.overall_score != null ? (
                              <StatusBadge tone={scoreTone(r.overall_score)} className="font-mono tabular-nums">
                                {Math.round(r.overall_score)}/100
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="neutral">Not analyzed</StatusBadge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {r.has_analysis ? (
                                <Button asChild variant="outline" size="xs">
                                  <Link to={`/resume/${r.id}/analysis`}>
                                    View Analysis
                                    <ArrowRight className="size-3" />
                                  </Link>
                                </Button>
                              ) : (
                                <Button
                                  size="xs"
                                  onClick={() => handleAnalyze(r.id)}
                                  disabled={analyzingId === r.id}
                                >
                                  {analyzingId === r.id && <Loader2 className="size-3 animate-spin" />}
                                  {analyzingId === r.id ? 'Analyzing…' : 'Analyze'}
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => setDeleteTarget(r)}
                                aria-label={`Delete ${r.original_filename}`}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          </>
        )}

        {/* Delete Confirmation Dialog */}
        <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete resume version?</DialogTitle>
              <DialogDescription>
                This will remove <span className="font-medium text-foreground">{deleteTarget?.original_filename}</span> (v{deleteTarget?.version}) from your active resumes.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={confirmDelete} disabled={deleting}>
                {deleting && <Loader2 className="size-3.5 animate-spin" />}
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </AppShell>
  );
}
