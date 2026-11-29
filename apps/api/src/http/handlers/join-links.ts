import type { UseCases } from '../../use-cases.js';
import { toGroupDto, toGroupSummaryDto, toJoinLinkDto } from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

type Deps = Pick<
  UseCases,
  'createJoinLink' | 'listJoinLinks' | 'revokeJoinLink' | 'previewJoinLink' | 'joinGroup'
>;

const dateOrNull = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : new Date(value);

export function joinLinkHandlers(useCases: Deps) {
  const listJoinLinks: Handler<'listJoinLinks'> = async (
    request,
  ): Promise<ResponseBody<'listJoinLinks', 200>> => {
    const links = await useCases.listJoinLinks.execute(
      requireActor(request),
      request.params.groupId,
    );
    return { items: links.map(toJoinLinkDto) };
  };

  const createJoinLink: Handler<'createJoinLink'> = async (request, reply) => {
    const created = await useCases.createJoinLink.execute(requireActor(request), {
      groupId: request.params.groupId,
      expiresAt: dateOrNull(request.body.expiresAt),
      maxUses: request.body.maxUses,
    });
    const body: ResponseBody<'createJoinLink', 201> = {
      ...toJoinLinkDto(created),
      token: created.token,
      code: created.code,
    };
    // The secrets must never be cached anywhere along the way.
    return reply.status(201).header('cache-control', 'no-store').send(body);
  };

  const revokeJoinLink: Handler<'revokeJoinLink'> = async (request, reply) => {
    await useCases.revokeJoinLink.execute(requireActor(request), request.params);
    return reply.status(204).send();
  };

  const previewJoinLink: Handler<'previewJoinLink'> = async (
    request,
  ): Promise<ResponseBody<'previewJoinLink', 200>> => {
    const preview = await useCases.previewJoinLink.execute(
      requireActor(request),
      request.params.token,
    );
    return { group: toGroupSummaryDto(preview.group), alreadyMember: preview.alreadyMember };
  };

  const joinGroup: Handler<'joinGroup'> = async (
    request,
  ): Promise<ResponseBody<'joinGroup', 200>> => {
    const actor = requireActor(request);
    const group = await useCases.joinGroup.execute(actor, request.params.token);
    return toGroupDto(group, actor.userId);
  };

  return { listJoinLinks, createJoinLink, revokeJoinLink, previewJoinLink, joinGroup };
}
