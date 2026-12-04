import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { applicationsApi, jobsApi } from '../api/endpoints'
import ApplicationStatusBadge from '../components/ApplicationStatusBadge'
import ConfirmDialog from '../components/ui/ConfirmDialog'
import LoadingScreen from '../components/LoadingScreen'
import { useAuth } from '../hooks/useAuth'
import { useToast } from '../hooks/useToast'
import {
  needsStatusChangeConfirm,
  statusChangeConfirmMessage,
} from '../lib/applicationStatusConfirm'
import { apiErrorMessage } from '../lib/apiErrorMessage'
import { formatDateTime } from '../lib/formatDateTime'
import { interviewSummary } from '../lib/interviewDisplay'
import { compareApplicants } from '../lib/matchScore'
import { candidateHasSkill, matchScoreBadgeClass } from '../lib/matchScoreStyles'
import { missingRequiredSkills } from '../lib/missingSkills'
import { normalizeEmployerJob, normalizeScoredApplication } from '../lib/normalizeApi'
import {
  getPreviewEmployerJob,
  loadPreviewJobApplicants,
  updatePreviewApplicantStatus,
} from '../lib/employerPreview'
import { isPreviewUser } from '../lib/preview'
import type { ApplicationStatus, EmployerJob, ScoredApplication } from '../types'

const STATUS_OPTIONS: ApplicationStatus[] = ['Pending', 'Interviewing', 'Rejected', 'Accepted']
type StatusFilter = 'All' | ApplicationStatus

function EmployerApplicantsPage() {
  const { jobId } = useParams<{ jobId: string }>()
  const { user } = useAuth()
  const previewMode = isPreviewUser(user?.id)
  const { pushToast } = useToast()

  const [job, setJob] = useState<EmployerJob | null>(null)
  const [applicants, setApplicants] = useState<ScoredApplication[]>([])
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const pendingUpdates = useRef(new Set<string>())
  // Bumped by each background refresh, so an older refresh can't overwrite a newer one.
  const refreshSeq = useRef(0)
  // Applications whose status/slot this page itself has saved via a direct PUT response.
  // GET /applicants can still echo a stale value for one of these right after the write, so a
  // background refresh keeps the locally-confirmed value for these rows and only these rows;
  // every other row has no such race and always takes the fresh value (FP-EMP-3, FP-SCHED-2).
  const locallyConfirmed = useRef(new Set<string>())
  const [updatingIds, setUpdatingIds] = useState<ReadonlySet<string>>(new Set())
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    applicationId: string
    status: ApplicationStatus
  } | null>(null)

  const loadPage = useCallback(async () => {
    if (!jobId) {
      return
    }

    setIsLoading(true)
    setLoadError(null)
    setInfoMessage(null)

    if (previewMode) {
      const previewJob = getPreviewEmployerJob(jobId)
      if (!previewJob) {
        setLoadError('Job not found.')
        setIsLoading(false)
        return
      }
      setJob(previewJob)
      setApplicants(loadPreviewJobApplicants(jobId))
      setInfoMessage(
        'Preview mode: applicants appear when a candidate applies to this job in the candidate preview.',
      )
      setIsLoading(false)
      return
    }

    try {
      const [jobResult, applicantResult] = await Promise.all([
        jobsApi.get(jobId),
        applicationsApi.listApplicants(jobId),
      ])
      setJob(normalizeEmployerJob({ ...jobResult, applicant_count: applicantResult.length }))
      setApplicants(applicantResult.map(normalizeScoredApplication))
    } catch (err) {
      setLoadError(apiErrorMessage(err, 'Could not load applicants. Please try again.'))
    } finally {
      setIsLoading(false)
    }
  }, [jobId, previewMode])

  useEffect(() => {
    void loadPage()
  }, [loadPage])

  const filtered = useMemo(() => {
    if (statusFilter === 'All') {
      return applicants
    }
    return applicants.filter((item) => item.status === statusFilter)
  }, [applicants, statusFilter])

  const summary = useMemo(() => {
    const counts = { Pending: 0, Interviewing: 0, Rejected: 0, Accepted: 0 }
    for (const app of applicants) {
      counts[app.status] += 1
    }
    return counts
  }, [applicants])

  // Re-read the job and applicants after a status change, without the full-page spinner. The job
  // may have been edited in another tab since this page loaded, so match scores and skills can be
  // stale; this also fills in the time of an interview booked after the page loaded.
  async function refreshApplicants(forJobId: string) {
    const seq = ++refreshSeq.current
    try {
      const [jobResult, applicantResult] = await Promise.all([
        jobsApi.get(forJobId),
        applicationsApi.listApplicants(forJobId),
      ])
      if (seq !== refreshSeq.current) return
      const freshList = applicantResult.map(normalizeScoredApplication)
      setJob(normalizeEmployerJob({ ...jobResult, applicant_count: freshList.length }))
      // Take the fresh score, skills, booking and interview time for every row unconditionally --
      // a booking is the candidate's own action and can change at any time regardless of anything
      // this page has done, so it must never be pinned to an old value (FP-SCHED-2). The one
      // exception is `status` on a row this page has itself locally confirmed via a direct PUT
      // response (locallyConfirmed): the list endpoint can still echo a stale status for that row
      // for a while after the write, so keep the locally-confirmed status there instead of
      // regressing it. Every other row's status has no such race -- a status change made elsewhere
      // (another tab/session) must show up here, not be discarded (FP-EMP-3). Re-sort, since the
      // fresh scores and statuses can change the order (FP-EMP-3).
      setApplicants((currentList) => {
        const currentById = new Map(currentList.map((item) => [item.id, item]))
        return freshList
          .map((fresh) => {
            if (!locallyConfirmed.current.has(fresh.id)) return fresh
            const item = currentById.get(fresh.id)
            if (!item) return fresh
            return { ...fresh, status: item.status }
          })
          .sort(compareApplicants)
      })
    } catch {
      // Status change already succeeded; keep the row as updated (a booking still shows "Booked (slot …)").
    }
  }

  async function applyStatusChange(applicationId: string, status: ApplicationStatus) {
    if (pendingUpdates.current.has(applicationId)) return
    pendingUpdates.current.add(applicationId)
    setUpdatingIds(new Set(pendingUpdates.current))
    setStatusError(null)

    try {
      let savedStatus = status
      if (previewMode) {
        const updated = updatePreviewApplicantStatus(applicationId, status)
        if (updated) {
          setApplicants((currentList) =>
            currentList.map((item) => (item.id === applicationId ? updated : item)),
          )
        }
      } else {
        const updated = await applicationsApi.setStatus(applicationId, status)
        savedStatus = updated.status
        locallyConfirmed.current.add(applicationId)
        // The candidate may have booked after this page loaded, so take the booking from the response
        // rather than trusting the cached row. Keep the cached slot details only if they are for that slot.
        const slotId = updated.interview_slot_id ?? null
        setApplicants((currentList) =>
          currentList.map((item) =>
            item.id === applicationId
              ? {
                  ...item,
                  status: savedStatus,
                  interview_slot_id: slotId,
                  interview_slot: item.interview_slot?.id === slotId ? item.interview_slot : null,
                }
              : item,
          ),
        )
        if (jobId) {
          void refreshApplicants(jobId)
        }
      }
      if (savedStatus === 'Accepted') {
        pushToast('Applicant accepted', 'success')
      } else if (savedStatus === 'Rejected') {
        pushToast('Applicant rejected', 'error')
      } else {
        pushToast(`Status updated to ${savedStatus}`, 'info')
      }
    } catch (err) {
      setStatusError(apiErrorMessage(err, 'Could not update status. Please try again.'))
    } finally {
      pendingUpdates.current.delete(applicationId)
      setUpdatingIds(new Set(pendingUpdates.current))
    }
  }

  function handleStatusSelect(applicationId: string, status: ApplicationStatus) {
    const current = applicants.find((item) => item.id === applicationId)
    if (!current || current.status === status || pendingUpdates.current.has(applicationId)) {
      return
    }
    if (needsStatusChangeConfirm(current.status, status)) {
      setPendingStatusChange({ applicationId, status })
      return
    }
    void applyStatusChange(applicationId, status)
  }

  if (!jobId) {
    return <Navigate to="/employer" replace />
  }

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <LoadingScreen />
      </div>
    )
  }

  if (loadError || !job) {
    return (
      <>
        <p className="rounded-panel border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {loadError ?? 'Job not found.'}
        </p>
        <Link to="/employer" className="mt-4 inline-block text-sm font-medium text-brand underline">
          Back to jobs
        </Link>
      </>
    )
  }

  const pendingApplicant = pendingStatusChange
    ? applicants.find((a) => a.id === pendingStatusChange.applicationId)
    : null

  return (
    <>
      <Link to="/employer" className="text-sm font-medium text-muted hover:text-ink">
        ← Back to jobs
      </Link>

      <h1 className="mt-4 text-2xl font-semibold text-ink">Applicants</h1>
      <p className="mt-2 text-sm text-muted">{job.title} — sorted by match score (highest first).</p>

      {applicants.length > 0 && (
        <p className="mt-3 text-sm text-muted">
          {applicants.length} applicant{applicants.length === 1 ? '' : 's'} · {summary.Pending} pending ·{' '}
          {summary.Interviewing} interviewing · {summary.Accepted} accepted · {summary.Rejected} rejected
        </p>
      )}

      {infoMessage && (
        <p className="mt-4 rounded-panel border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {infoMessage}
        </p>
      )}

      {statusError && (
        <p className="mt-4 rounded-panel border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {statusError}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {(['All', ...STATUS_OPTIONS] as StatusFilter[]).map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => setStatusFilter(chip)}
            className={`filter-chip ${statusFilter === chip ? 'filter-chip-active' : ''}`}
          >
            {chip}
          </button>
        ))}
      </div>

      {filtered.length === 0 && (
        <p className="mt-6 rounded-panel border border-dashed border-line px-4 py-8 text-center text-sm text-muted">
          {applicants.length === 0
            ? 'No applicants yet. Share this job so candidates can apply.'
            : 'No applicants in this category.'}
        </p>
      )}

      {filtered.length > 0 && (
        <ul className="mt-6 space-y-3">
          {filtered.map((applicant) => {
            const candidateSkills = applicant.candidate?.skills ?? []
            const required = job.required_skills ?? []
            const missing = missingRequiredSkills(required, candidateSkills)
            const interviewBooked = Boolean(applicant.interview_slot || applicant.interview_slot_id)

            return (
              <li key={applicant.id} className="card-panel p-4 transition hover:shadow-card-hover">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-medium text-ink">
                      {applicant.candidate?.display_name ?? 'Candidate'}
                    </h2>
                    {/* Two distinct accounts can share a display name (FP-EMP-3); a short, stable
                        fragment of the candidate's own id keeps otherwise-identical cards tellable
                        apart without showing email or the full id. Kept out of the <h2> so it
                        doesn't change the heading's accessible name. */}
                    <p
                      className="text-xs text-muted"
                      title={`Candidate ID: ${applicant.candidate?.id ?? applicant.candidate_id}`}
                    >
                      {/* Wrapped in parens (not just a leading '#') so the badge's last character is
                          never a digit -- plain text concatenation in the DOM has no separator, and
                          an id fragment ending in a digit would otherwise run into an adjacent "N%
                          match" and read as a different number (e.g. "...10% match" for a 0% score). */}
                      (#{(applicant.candidate?.id ?? applicant.candidate_id).slice(0, 8)})
                    </p>
                    <span
                      className={`mt-2 inline-block rounded-md px-2 py-1 text-xs font-bold ${matchScoreBadgeClass(applicant.match_score)}`}
                    >
                      {applicant.match_score}% match
                    </span>
                  </div>
                  <ApplicationStatusBadge status={applicant.status} interviewBooked={interviewBooked} />
                </div>

                {missing.length > 0 && (
                  <p className="mt-2 text-xs text-muted">
                    Missing: {missing.join(', ')}
                  </p>
                )}

                {candidateSkills.length > 0 ? (
                  <ul className="mt-3 flex flex-wrap gap-2" aria-label="Candidate skills">
                    {candidateSkills.map((skill) => (
                      <li
                        key={skill}
                        className={`rounded-full px-2.5 py-0.5 text-xs ${
                          candidateHasSkill(required, skill)
                            ? 'bg-green-100 text-green-800'
                            : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {skill}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-xs text-muted">No skills listed.</p>
                )}

                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="font-medium text-gray-700">Applied</dt>
                    <dd className="mt-1 text-gray-600">{formatDateTime(applicant.created_at)}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-gray-700">Interview</dt>
                    <dd className="mt-1 text-gray-600">{interviewSummary(applicant)}</dd>
                  </div>
                </dl>

                <div className="mt-4">
                  <label htmlFor={`status-${applicant.id}`} className="block text-sm font-medium text-gray-700">
                    Update status
                  </label>
                  <select
                    id={`status-${applicant.id}`}
                    value={applicant.status}
                    disabled={updatingIds.has(applicant.id)}
                    onChange={(e) => handleStatusSelect(applicant.id, e.target.value as ApplicationStatus)}
                    className="mt-1 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-gray-500 focus:outline-none disabled:opacity-50"
                  >
                    {STATUS_OPTIONS.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(pendingStatusChange && pendingApplicant)}
        title="Change applicant status?"
        message={
          pendingStatusChange && pendingApplicant
            ? statusChangeConfirmMessage(
                pendingApplicant.candidate?.display_name ?? 'This applicant',
                pendingApplicant.status,
                pendingStatusChange.status,
              )
            : ''
        }
        onCancel={() => setPendingStatusChange(null)}
        onConfirm={() => {
          if (pendingStatusChange) {
            void applyStatusChange(pendingStatusChange.applicationId, pendingStatusChange.status)
          }
          setPendingStatusChange(null)
        }}
      />
    </>
  )
}

export default EmployerApplicantsPage
