import type { UseCases } from '../../use-cases.js';
import { expectedVersionFrom, groupEtag, toGroupDto, toMemberDto } from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

type Deps = Pick<
  UseCases,
  | 'createGroup'
  | 'listMyGroups'
  | 'getGroup'
  | 'updateGroup'
  | 'deleteGroup'
  | 'transferOwnership'
  | 'listMembers'
  | 'changeMemberRole'
  | 'removeMember'
>;

export function groupHandlers(useCases: Deps) {
  const listMyGroups: Handler<'listMyGroups'> = async (
    request,
  ): Promise<ResponseBody<'listMyGroups', 200>> => {
    const actor = requireActor(request);
    const page = await useCases.listMyGroups.execute(actor, request.query);
    return {
      items: page.items.map((g) => toGroupDto(g, actor.userId)),
      nextCursor: page.nextCursor,
    };
  };

  const createGroup: Handler<'createGroup'> = async (request, reply) => {
    const actor = requireActor(request);
    const group = await useCases.createGroup.execute(actor, request.body);
    const body: ResponseBody<'createGroup', 201> = toGroupDto(group, actor.userId);
    return reply.status(201).header('etag', groupEtag(group)).send(body);
  };

  const getGroup: Handler<'getGroup'> = async (request, reply) => {
    const actor = requireActor(request);
    const group = await useCases.getGroup.execute(actor, request.params.groupId);
    const body: ResponseBody<'getGroup', 200> = toGroupDto(group, actor.userId);
    return reply.header('etag', groupEtag(group)).send(body);
  };

  const updateGroup: Handler<'updateGroup'> = async (request, reply) => {
    const actor = requireActor(request);
    const group = await useCases.updateGroup.execute(actor, {
      groupId: request.params.groupId,
      ...request.body,
      expectedVersion: expectedVersionFrom(request.headers['if-match']),
    });
    const body: ResponseBody<'updateGroup', 200> = toGroupDto(group, actor.userId);
    return reply.header('etag', groupEtag(group)).send(body);
  };

  const deleteGroup: Handler<'deleteGroup'> = async (request, reply) => {
    await useCases.deleteGroup.execute(requireActor(request), request.params.groupId);
    return reply.status(204).send();
  };

  const transferGroupOwnership: Handler<'transferGroupOwnership'> = async (
    request,
  ): Promise<ResponseBody<'transferGroupOwnership', 200>> => {
    const actor = requireActor(request);
    const group = await useCases.transferOwnership.execute(actor, {
      groupId: request.params.groupId,
      userId: request.body.userId,
    });
    return toGroupDto(group, actor.userId);
  };

  const listGroupMembers: Handler<'listGroupMembers'> = async (
    request,
  ): Promise<ResponseBody<'listGroupMembers', 200>> => {
    const members = await useCases.listMembers.execute(
      requireActor(request),
      request.params.groupId,
    );
    return { items: members.map(toMemberDto) };
  };

  const updateGroupMember: Handler<'updateGroupMember'> = async (
    request,
  ): Promise<ResponseBody<'updateGroupMember', 200>> => {
    const member = await useCases.changeMemberRole.execute(requireActor(request), {
      ...request.params,
      role: request.body.role,
    });
    return toMemberDto(member);
  };

  const removeGroupMember: Handler<'removeGroupMember'> = async (request, reply) => {
    await useCases.removeMember.execute(requireActor(request), request.params);
    return reply.status(204).send();
  };

  return {
    listMyGroups,
    createGroup,
    getGroup,
    updateGroup,
    deleteGroup,
    transferGroupOwnership,
    listGroupMembers,
    updateGroupMember,
    removeGroupMember,
  };
}
