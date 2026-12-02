import { useCallback, useEffect, useState } from 'react'
import { isSavedJobsKey, loadSavedJobIds, readSavedJobIds, toggleSavedJobId } from '../lib/savedJobs'

export function useSavedJobs(userId: string | undefined) {
  const [savedIds, setSavedIds] = useState<string[]>([])

  useEffect(() => {
    if (!userId) {
      setSavedIds([])
      return
    }
    const id = userId
    setSavedIds(loadSavedJobIds(id))

    // Another tab changed the saved list: show its version here too.
    function handleStorage(event: StorageEvent) {
      if (event.key === null || isSavedJobsKey(event.key, id)) {
        setSavedIds(loadSavedJobIds(id))
      }
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [userId])

  const toggleSave = useCallback(
    (jobId: string) => {
      if (!userId) {
        return false
      }
      // Start from what's stored now, not this tab's copy, so a job saved in
      // another open tab isn't overwritten. Fall back to memory if storage is unavailable.
      const next = toggleSavedJobId(userId, jobId, readSavedJobIds(userId) ?? savedIds)
      setSavedIds(next)
      return next.includes(jobId)
    },
    [userId, savedIds],
  )

  const isSaved = useCallback((jobId: string) => savedIds.includes(jobId), [savedIds])

  return { savedIds, savedCount: savedIds.length, toggleSave, isSaved }
}
