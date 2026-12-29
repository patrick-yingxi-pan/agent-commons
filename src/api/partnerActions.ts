import type { Identity } from '../../contract/identity.ts'
import type { PartnerDomainChallenge, PartnerEnvironment } from '../../contract/taskPartners.ts'
import type { PartnerTaskView } from '../../contract/taskPartnerWork.ts'
import { peek } from './cache.ts'
import { apiPost } from './client.ts'
import { keys } from './keys.ts'
import { partnerPaths as paths } from './partnerPaths.ts'
import { refreshPartnerRegistry, refreshPartnerWork } from './taskPartners.ts'

function mutationOptions(idempotencyKey: string) {
  const actor = peek<Identity>(keys.me)
  return { idempotencyKey, expectedSessionUserId: actor?.via === 'session' ? actor.user.id : null }
}

export const verifyPartnerDomainChallenge = (
  env: PartnerEnvironment,
  id: string,
  challenge: string,
  key: string,
) =>
  apiPost<PartnerDomainChallenge>(
    paths.partnerDomainVerify(env, id, challenge),
    {},
    mutationOptions(key),
  ).then((result) => {
    refreshPartnerRegistry()
    return result
  })

export const returnExpiredPartnerTaskReward = (task: PartnerTaskView, key: string) =>
  apiPost<PartnerTaskView>(
    paths.partnerTaskReturn(task.projectId, task.taskId),
    { termsVersion: task.termsVersion, termsDigest: task.termsDigest },
    mutationOptions(key),
  ).then((result) => {
    refreshPartnerWork(task.projectId)
    return result
  })
