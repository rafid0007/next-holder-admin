"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Flag, Star } from "lucide-react";
import { Card, CardBody } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, SearchInput, Select, Textarea } from "@/components/ui/field";
import { Drawer, Modal } from "@/components/ui/modal";
import { DataTable, type Column } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { DefinitionList, EmptyState, FilterBar, PageHeader, UserCell } from "@/components/ui/misc";
import { ErrorState, InlineError, TableSkeleton } from "@/components/ui/states";
import { RequirePermission } from "@/components/layout/permission-gate";
import { ApiError } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { useAdminSession } from "@/lib/api/admin-session";
import {
  hideReviewAdmin, listAdminReviews, listReviewReports, resolveReviewReport, unhideReviewAdmin,
} from "@/lib/api/admin";
import type { AdminReview, AdminReviewReport } from "@/lib/api/admin-types";
import { formatDateTime, humanize, number, relativeTime } from "@/lib/utils";

const ROLE_LABEL: Record<string, string> = {
  tenant: "Guest / tenant",
  landlord: "Host / landlord",
  service_provider: "Service provider",
};

const REASON_LABEL: Record<string, string> = {
  fake: "Fake / not a real stay",
  offensive: "Offensive or abusive",
  personal_info: "Shares personal info",
  irrelevant: "Irrelevant",
  other: "Other",
};

const REVIEW_STATUS_LABEL: Record<string, string> = {
  pending_reveal: "Awaiting reveal",
  published: "Published",
  hidden: "Hidden",
};

export default function ReviewsPage() {
  return (
    <RequirePermission codes={["reviews.view"]}>
      <Reviews />
    </RequirePermission>
  );
}

function Reviews() {
  const [tab, setTab] = useState("reports");
  const [open, setOpen] = useState<AdminReview | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const changed = useCallback(() => setReloadKey((k) => k + 1), []);

  return (
    <>
      <PageHeader
        title="Reviews"
        description="Verified reviews between guests, tenants, hosts and service providers, and reports raised against them."
      />
      <Card>
        <Tabs
          items={[
            { id: "reports", label: "Reported" },
            { id: "all", label: "All reviews" },
          ]}
          value={tab}
          onChange={setTab}
          className="px-3"
        />
        {tab === "reports" ? (
          <Reports reloadKey={reloadKey} onOpenReview={setOpen} onChanged={changed} />
        ) : (
          <AllReviews reloadKey={reloadKey} onOpenReview={setOpen} />
        )}
      </Card>
      <ReviewDrawer review={open} onClose={() => setOpen(null)} onChanged={changed} />
    </>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`size-3.5 ${i <= rating ? "fill-amber-400 text-amber-400" : "text-ink-subtle"}`}
        />
      ))}
    </span>
  );
}

function subjectOf(review: AdminReview) {
  if (review.target === "property") return review.property?.title ?? "Property";
  return review.reviewee?.fullName ?? "—";
}

function ReviewStatus({ status }: { status: AdminReview["status"] }) {
  if (status === "pending_reveal") return <Badge tone="warn">{REVIEW_STATUS_LABEL[status]}</Badge>;
  return <StatusBadge status={status} />;
}

/* ------------------------------ all reviews ------------------------------ */

function AllReviews({
  reloadKey,
  onOpenReview,
}: {
  reloadKey: number;
  onOpenReview: (review: AdminReview) => void;
}) {
  const [status, setStatus] = useState("all");
  const [role, setRole] = useState("all");
  const [rating, setRating] = useState("all");
  const [search, setSearch] = useState("");

  const feed = useApi(
    useCallback(
      () =>
        listAdminReviews({
          status: status === "all" ? undefined : status,
          role: role === "all" ? undefined : role === "property" ? undefined : role,
          target: role === "property" ? "property" : undefined,
          rating: rating === "all" ? undefined : rating,
          search: search.trim() || undefined,
          _: reloadKey,
        }),
      [status, role, rating, search, reloadKey],
    ),
  );
  const rows = useMemo(() => feed.data?.results ?? [], [feed.data]);

  const columns: Column<AdminReview>[] = [
    {
      key: "review",
      header: "Review",
      cell: (row) => (
        <span className="block max-w-80">
          <span className="flex items-center gap-2">
            <Stars rating={row.rating} />
            {row.openReportCount > 0 && <Badge tone="bad">{row.openReportCount} open report{row.openReportCount === 1 ? "" : "s"}</Badge>}
          </span>
          <span className="text-ink-muted mt-0.5 block truncate text-[13px]">
            {row.comment || <em className="text-ink-subtle">No comment</em>}
          </span>
        </span>
      ),
    },
    {
      key: "subject",
      header: "About",
      hideOnMobile: true,
      cell: (row) => (
        <UserCell
          name={subjectOf(row)}
          meta={row.target === "property" ? "Property" : ROLE_LABEL[row.revieweeRole] ?? ""}
        />
      ),
    },
    {
      key: "by",
      header: "By",
      hideOnMobile: true,
      cell: (row) => <UserCell name={row.reviewer.fullName} meta={relativeTime(row.createdAt)} />,
    },
    { key: "status", header: "Status", cell: (row) => <ReviewStatus status={row.status} /> },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (row) => (
        <Button size="sm" variant="subtle" onClick={() => onOpenReview(row)}>
          Open
        </Button>
      ),
    },
  ];

  return (
    <>
      <FilterBar>
        <SearchInput
          aria-label="Search reviews"
          placeholder="Comment, reviewer, reviewee or property"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:w-72"
        />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
          <option value="all">Any status</option>
          <option value="published">Published</option>
          <option value="pending_reveal">Awaiting reveal</option>
          <option value="hidden">Hidden</option>
        </Select>
        <Select aria-label="About" value={role} onChange={(e) => setRole(e.target.value)} className="w-auto">
          <option value="all">Anyone</option>
          <option value="landlord">Hosts / landlords</option>
          <option value="tenant">Guests / tenants</option>
          <option value="service_provider">Service providers</option>
          <option value="property">Properties</option>
        </Select>
        <Select aria-label="Rating" value={rating} onChange={(e) => setRating(e.target.value)} className="w-auto">
          <option value="all">Any rating</option>
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>{n} star{n === 1 ? "" : "s"}</option>
          ))}
        </Select>
        <span className="text-ink-subtle ml-auto text-[13px]">{number(feed.data?.count ?? 0)} total</span>
      </FilterBar>

      {feed.error ? (
        <CardBody>
          <ErrorState error={feed.error} onRetry={feed.refetch} resource="reviews" />
        </CardBody>
      ) : feed.loading && !feed.data ? (
        <TableSkeleton rows={5} columns={5} />
      ) : rows.length === 0 ? (
        <CardBody>
          <EmptyState
            icon={<Star className="size-5" />}
            title="No reviews"
            description="Reviews appear here once guests, tenants, hosts or providers submit them."
          />
        </CardBody>
      ) : (
        <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} pageSize={10} />
      )}
    </>
  );
}

/* -------------------------------- reports -------------------------------- */

function Reports({
  reloadKey,
  onOpenReview,
  onChanged,
}: {
  reloadKey: number;
  onOpenReview: (review: AdminReview) => void;
  onChanged: () => void;
}) {
  const { can } = useAdminSession();
  const [status, setStatus] = useState("open");
  const [resolving, setResolving] = useState<AdminReviewReport | null>(null);

  const feed = useApi(
    useCallback(
      () => listReviewReports({ status: status === "all" ? undefined : status, _: reloadKey }),
      [status, reloadKey],
    ),
  );
  const rows = useMemo(() => feed.data?.results ?? [], [feed.data]);

  const columns: Column<AdminReviewReport>[] = [
    {
      key: "review",
      header: "Reported review",
      cell: (row) => (
        <button
          type="button"
          className="focus-ring block max-w-80 text-left"
          onClick={() => onOpenReview(row.review)}
        >
          <span className="flex items-center gap-2">
            <Stars rating={row.review.rating} />
            <span className="text-ink-subtle text-xs">about {subjectOf(row.review)}</span>
          </span>
          <span className="text-ink-muted mt-0.5 block truncate text-[13px] hover:underline">
            {row.review.comment || "No comment"}
          </span>
        </button>
      ),
    },
    {
      key: "reason",
      header: "Reason",
      cell: (row) => (
        <span className="block max-w-56">
          <span className="text-ink block text-[13px]">{REASON_LABEL[row.reason] ?? humanize(row.reason)}</span>
          {row.details && <span className="text-ink-subtle block truncate text-xs">{row.details}</span>}
        </span>
      ),
    },
    {
      key: "by",
      header: "Reported by",
      hideOnMobile: true,
      cell: (row) => <UserCell name={row.reporter.fullName} meta={relativeTime(row.createdAt)} />,
    },
    { key: "status", header: "Status", cell: (row) => <StatusBadge status={row.status} /> },
    {
      key: "actions",
      header: "",
      align: "right",
      cell: (row) =>
        row.status === "open" && can("reviews.moderate") ? (
          <Button size="sm" variant="subtle" onClick={() => setResolving(row)}>
            Resolve
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <FilterBar>
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto">
          <option value="open">Open</option>
          <option value="actioned">Actioned</option>
          <option value="dismissed">Dismissed</option>
          <option value="all">All</option>
        </Select>
        <span className="text-ink-subtle ml-auto text-[13px]">{number(feed.data?.count ?? 0)} total</span>
      </FilterBar>

      {feed.error ? (
        <CardBody>
          <ErrorState error={feed.error} onRetry={feed.refetch} resource="review reports" />
        </CardBody>
      ) : feed.loading && !feed.data ? (
        <TableSkeleton rows={5} columns={5} />
      ) : rows.length === 0 ? (
        <CardBody>
          <EmptyState
            icon={<Flag className="size-5" />}
            title="No reported reviews"
            description="Users can report reviews that are fake, abusive or share personal details."
          />
        </CardBody>
      ) : (
        <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} pageSize={10} />
      )}

      <ResolveModal
        report={resolving}
        onClose={() => setResolving(null)}
        onDone={() => {
          feed.refetch();
          onChanged();
        }}
      />
    </>
  );
}

function ResolveModal({
  report,
  onClose,
  onDone,
}: {
  report: AdminReviewReport | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [action, setAction] = useState<"dismiss" | "hide_review">("dismiss");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  return (
    <Modal
      open={report != null}
      onClose={onClose}
      size="sm"
      title="Resolve this report"
      description="Hiding the review removes it from public pages and averages, and closes every open report against it."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={action === "hide_review" ? "danger" : "primary"}
            disabled={busy}
            onClick={async () => {
              if (!report) return;
              setBusy(true);
              setFailure(null);
              try {
                await resolveReviewReport(report.id, action, note.trim() || undefined);
                onDone();
                onClose();
                setNote("");
              } catch (caught) {
                setFailure(caught instanceof ApiError ? caught : new ApiError(0, "Could not resolve"));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Saving…" : action === "dismiss" ? "Dismiss report" : "Hide review"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {failure && <InlineError error={failure} />}
        {report && (
          <div className="bg-surface-muted border-line rounded-xl border p-3.5">
            <Stars rating={report.review.rating} />
            <p className="text-ink-muted mt-1 text-[13px] leading-5">{report.review.comment || "No comment"}</p>
          </div>
        )}
        <Field label="Action">
          <Select value={action} onChange={(e) => setAction(e.target.value as typeof action)}>
            <option value="dismiss">Dismiss: the review stays up</option>
            <option value="hide_review">Hide the review</option>
          </Select>
        </Field>
        <Field label="Note" hint="Stored on the report and the audit log.">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Shares the guest's phone number." />
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------ review drawer ----------------------------- */

function ReviewDrawer({
  review,
  onClose,
  onChanged,
}: {
  review: AdminReview | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { can } = useAdminSession();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  const canModerate = can("reviews.moderate");

  async function run(action: "hide" | "unhide") {
    if (!review) return;
    if (action === "hide" && !reason.trim()) {
      setFailure(new ApiError(400, "Give a reason for hiding this review."));
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      if (action === "hide") await hideReviewAdmin(review.id, reason.trim());
      else await unhideReviewAdmin(review.id, reason.trim() || undefined);
      setReason("");
      onChanged();
      onClose();
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught : new ApiError(0, "Could not update the review"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      open={review != null}
      onClose={() => {
        setFailure(null);
        onClose();
      }}
      title={review ? `Review #${review.id}` : ""}
      subtitle={review ? `About ${subjectOf(review)}` : undefined}
      footer={
        canModerate && review ? (
          review.status === "hidden" ? (
            <Button variant="primary" disabled={busy} onClick={() => run("unhide")}>
              Restore review
            </Button>
          ) : (
            <Button variant="danger" disabled={busy} onClick={() => run("hide")}>
              Hide review
            </Button>
          )
        ) : null
      }
    >
      {review && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Stars rating={review.rating} />
            <ReviewStatus status={review.status} />
            <Badge tone="neutral">{review.target === "property" ? "Property" : ROLE_LABEL[review.revieweeRole]}</Badge>
            {review.period === "midterm" && <Badge tone="info">Mid-lease</Badge>}
          </div>

          {failure && <InlineError error={failure} />}

          <p className="text-ink-muted text-[13px] leading-6 whitespace-pre-line">
            {review.comment || "No comment."}
          </p>

          {review.response && (
            <div className="bg-surface-muted border-line rounded-xl border p-3.5">
              <p className="text-ink-subtle text-xs">Public reply · {review.respondedAt ? formatDateTime(review.respondedAt) : ""}</p>
              <p className="text-ink-muted mt-1 text-[13px] leading-5">{review.response}</p>
            </div>
          )}

          <DefinitionList
            items={[
              { label: "Reviewer", value: `${review.reviewer.fullName} (${review.reviewer.email})` },
              {
                label: "About",
                value:
                  review.target === "property" && review.property ? (
                    <Link href={`/properties/${review.property.id}`} className="hover:underline">
                      {review.property.title}
                    </Link>
                  ) : (
                    `${review.reviewee?.fullName ?? "—"} (${review.reviewee?.email ?? ""})`
                  ),
              },
              { label: "Source", value: `${humanize(review.sourceType)} #${review.sourceId}` },
              { label: "Submitted", value: formatDateTime(review.createdAt) },
              { label: "Published", value: review.publishedAt ? formatDateTime(review.publishedAt) : "Not yet" },
              { label: "Open reports", value: String(review.openReportCount) },
            ]}
          />

          {review.status === "hidden" && (
            <div className="bg-brand-soft rounded-xl p-3.5">
              <p className="text-brand-ink text-xs font-medium">
                Hidden by {review.hiddenBy?.fullName ?? "staff"}
                {review.hiddenAt ? ` · ${formatDateTime(review.hiddenAt)}` : ""}
              </p>
              <p className="text-ink mt-1 text-[13px] leading-5">{review.hiddenReason}</p>
            </div>
          )}

          {canModerate && (
            <Field
              label={review.status === "hidden" ? "Reason for restoring (optional)" : "Reason for hiding"}
              hint="Stored on the audit log. The review's author and subject are not notified."
            >
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
        </div>
      )}
    </Drawer>
  );
}
