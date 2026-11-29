import type { UseCases } from '../../use-cases.js';
import { toGroupDto, toGroupInviteDto, toMyGroupInviteDto } from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

type Deps = Pick<
  UseCases,
  | 'createInvite'
  | 'listGroupInvites'
  | 'revokeInvite'
  | 'listMyInvites'
  | 'acceptInvite'
  | 'declineInvite'
>;

export function inviteHandlers(useCases: Deps) {
  const listGroupInvites: Handler<'listGroupInvites'> = async (
    request,
  ): Promise<ResponseBody<'listGroupInvites', 200>> => {
    const invites = await useCases.listGroupInvites.execute(
      requireActor(request),
      request.params.groupId,
    );
    return { items: invites.map(toGroupInviteDto) };
  };

  const createGroupInvite: Handler<'createGroupInvite'> = async (request, reply) => {
    const invite = await useCases.createInvite.execute(requireActor(request), {
      groupId: request.params.groupId,
      userId: request.body.userId,
    });
    const body: ResponseBody<'createGroupInvite', 201> = toGroupInviteDto(invite);
    return reply.status(201).send(body);
  };

  const revokeGroupInvite: Handler<'revokeGroupInvite'> = async (request, reply) => {
    await useCases.revokeInvite.execute(requireActor(request), request.params);
    return reply.status(204).send();
  };

  const listMyGroupInvites: Handler<'listMyGroupInvites'> = async (
    request,
  ): Promise<ResponseBody<'listMyGroupInvites', 200>> => {
    const invites = await useCases.listMyInvites.execute(requireActor(request));
    return { items: invites.map(toMyGroupInviteDto) };
  };

  const acceptGroupInvite: Handler<'acceptGroupInvite'> = async (
    request,
  ): Promise<ResponseBody<'acceptGroupInvite', 200>> => {
    const actor = requireActor(request);
    const group = await useCases.acceptInvite.execute(actor, request.params.inviteId);
    return toGroupDto(group, actor.userId);
  };

  const declineGroupInvite: Handler<'declineGroupInvite'> = async (request, reply) => {
    await useCases.declineInvite.execute(requireActor(request), request.params.inviteId);
    return reply.status(204).send();
  };

  return {
    listGroupInvites,
    createGroupInvite,
    revokeGroupInvite,
    listMyGroupInvites,
    acceptGroupInvite,
    declineGroupInvite,
  };
}
