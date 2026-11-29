import type { UseCases } from '../../use-cases.js';
import {
  eventEtag,
  expectedVersionFrom,
  toAvailabilityTallyDto,
  toEventDto,
  toEventSummaryDto,
  toVoteResultsDto,
} from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

type Deps = Pick<
  UseCases,
  | 'createEvent'
  | 'listGroupEvents'
  | 'getEvent'
  | 'updateEvent'
  | 'deleteEvent'
  | 'publishEvent'
  | 'cancelEvent'
  | 'completeEvent'
  | 'replaceInvitees'
  | 'addDateOption'
  | 'removeDateOption'
  | 'getAvailability'
  | 'setAvailability'
  | 'confirmDate'
  | 'setRsvp'
  | 'addCandidate'
  | 'removeCandidate'
  | 'openVoting'
  | 'closeVoting'
  | 'setSelectedGames'
  | 'castBallot'
  | 'getVoteResults'
>;

const toDate = (value: string) => new Date(value);
const toDateOrNull = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : new Date(value);

export function eventHandlers(useCases: Deps) {
  const listGroupEvents: Handler<'listGroupEvents'> = async (
    request,
  ): Promise<ResponseBody<'listGroupEvents', 200>> => {
    const page = await useCases.listGroupEvents.execute(requireActor(request), {
      groupId: request.params.groupId,
      ...request.query,
    });
    return { items: page.items.map(toEventSummaryDto), nextCursor: page.nextCursor };
  };

  const createEvent: Handler<'createEvent'> = async (request, reply) => {
    const { dateOptions, availabilityDeadline, votingDeadline, ...rest } = request.body;
    const view = await useCases.createEvent.execute(requireActor(request), {
      groupId: request.params.groupId,
      ...rest,
      dateOptions: dateOptions?.map((o) => ({
        startsAt: toDate(o.startsAt),
        endsAt: toDateOrNull(o.endsAt),
      })),
      availabilityDeadline: toDateOrNull(availabilityDeadline),
      votingDeadline: toDateOrNull(votingDeadline),
    });
    const body: ResponseBody<'createEvent', 201> = toEventDto(view);
    return reply.status(201).header('etag', eventEtag(view.event)).send(body);
  };

  const getEvent: Handler<'getEvent'> = async (request, reply) => {
    const view = await useCases.getEvent.execute(requireActor(request), request.params.eventId);
    const body: ResponseBody<'getEvent', 200> = toEventDto(view);
    return reply.header('etag', eventEtag(view.event)).send(body);
  };

  const updateEvent: Handler<'updateEvent'> = async (request, reply) => {
    const { availabilityDeadline, votingDeadline, ...rest } = request.body;
    const view = await useCases.updateEvent.execute(requireActor(request), {
      eventId: request.params.eventId,
      ...rest,
      availabilityDeadline: toDateOrNull(availabilityDeadline),
      votingDeadline: toDateOrNull(votingDeadline),
      expectedVersion: expectedVersionFrom(request.headers['if-match']),
    });
    const body: ResponseBody<'updateEvent', 200> = toEventDto(view);
    return reply.header('etag', eventEtag(view.event)).send(body);
  };

  const deleteEvent: Handler<'deleteEvent'> = async (request, reply) => {
    await useCases.deleteEvent.execute(requireActor(request), request.params.eventId);
    return reply.status(204).send();
  };

  const publishEvent: Handler<'publishEvent'> = async (
    request,
  ): Promise<ResponseBody<'publishEvent', 200>> =>
    toEventDto(await useCases.publishEvent.execute(requireActor(request), request.params.eventId));

  const cancelEvent: Handler<'cancelEvent'> = async (
    request,
  ): Promise<ResponseBody<'cancelEvent', 200>> =>
    toEventDto(await useCases.cancelEvent.execute(requireActor(request), request.params.eventId));

  const completeEvent: Handler<'completeEvent'> = async (
    request,
  ): Promise<ResponseBody<'completeEvent', 200>> =>
    toEventDto(await useCases.completeEvent.execute(requireActor(request), request.params.eventId));

  const replaceEventInvitees: Handler<'replaceEventInvitees'> = async (
    request,
  ): Promise<ResponseBody<'replaceEventInvitees', 200>> =>
    toEventDto(
      await useCases.replaceInvitees.execute(requireActor(request), {
        eventId: request.params.eventId,
        userIds: request.body.userIds,
      }),
    );

  const addDateOption: Handler<'addDateOption'> = async (request, reply) => {
    const view = await useCases.addDateOption.execute(requireActor(request), {
      eventId: request.params.eventId,
      startsAt: toDate(request.body.startsAt),
      endsAt: toDateOrNull(request.body.endsAt),
    });
    const body: ResponseBody<'addDateOption', 201> = toEventDto(view);
    return reply.status(201).send(body);
  };

  const removeDateOption: Handler<'removeDateOption'> = async (request, reply) => {
    await useCases.removeDateOption.execute(requireActor(request), request.params);
    return reply.status(204).send();
  };

  const getEventAvailability: Handler<'getEventAvailability'> = async (
    request,
  ): Promise<ResponseBody<'getEventAvailability', 200>> =>
    toAvailabilityTallyDto(
      await useCases.getAvailability.execute(requireActor(request), request.params.eventId),
    );

  const setMyAvailability: Handler<'setMyAvailability'> = async (
    request,
  ): Promise<ResponseBody<'setMyAvailability', 200>> =>
    toEventDto(
      await useCases.setAvailability.execute(requireActor(request), {
        eventId: request.params.eventId,
        answers: request.body.answers,
      }),
    );

  const confirmEventDate: Handler<'confirmEventDate'> = async (
    request,
  ): Promise<ResponseBody<'confirmEventDate', 200>> =>
    toEventDto(
      await useCases.confirmDate.execute(requireActor(request), {
        eventId: request.params.eventId,
        dateOptionId: request.body.dateOptionId,
      }),
    );

  const setMyRsvp: Handler<'setMyRsvp'> = async (
    request,
  ): Promise<ResponseBody<'setMyRsvp', 200>> =>
    toEventDto(
      await useCases.setRsvp.execute(requireActor(request), {
        eventId: request.params.eventId,
        rsvp: request.body.rsvp,
      }),
    );

  const addEventCandidate: Handler<'addEventCandidate'> = async (request, reply) => {
    const view = await useCases.addCandidate.execute(requireActor(request), {
      eventId: request.params.eventId,
      gameId: request.body.gameId,
    });
    const body: ResponseBody<'addEventCandidate', 201> = toEventDto(view);
    return reply.status(201).send(body);
  };

  const removeEventCandidate: Handler<'removeEventCandidate'> = async (request, reply) => {
    await useCases.removeCandidate.execute(requireActor(request), request.params);
    return reply.status(204).send();
  };

  const openVoting: Handler<'openVoting'> = async (
    request,
  ): Promise<ResponseBody<'openVoting', 200>> =>
    toEventDto(await useCases.openVoting.execute(requireActor(request), request.params.eventId));

  const closeVoting: Handler<'closeVoting'> = async (
    request,
  ): Promise<ResponseBody<'closeVoting', 200>> =>
    toEventDto(await useCases.closeVoting.execute(requireActor(request), request.params.eventId));

  const setSelectedGames: Handler<'setSelectedGames'> = async (
    request,
  ): Promise<ResponseBody<'setSelectedGames', 200>> =>
    toEventDto(
      await useCases.setSelectedGames.execute(requireActor(request), {
        eventId: request.params.eventId,
        gameIds: request.body.gameIds,
      }),
    );

  const setMyBallot: Handler<'setMyBallot'> = async (
    request,
  ): Promise<ResponseBody<'setMyBallot', 200>> =>
    toEventDto(
      await useCases.castBallot.execute(requireActor(request), {
        eventId: request.params.eventId,
        ballot: request.body,
      }),
    );

  const getVoteResults: Handler<'getVoteResults'> = async (
    request,
  ): Promise<ResponseBody<'getVoteResults', 200>> =>
    toVoteResultsDto(
      await useCases.getVoteResults.execute(requireActor(request), request.params.eventId),
    );

  return {
    addEventCandidate,
    removeEventCandidate,
    openVoting,
    closeVoting,
    setSelectedGames,
    setMyBallot,
    getVoteResults,
    listGroupEvents,
    createEvent,
    getEvent,
    updateEvent,
    deleteEvent,
    publishEvent,
    cancelEvent,
    completeEvent,
    replaceEventInvitees,
    addDateOption,
    removeDateOption,
    getEventAvailability,
    setMyAvailability,
    confirmEventDate,
    setMyRsvp,
  };
}
