import type { UseCases } from '../../use-cases.js';
import { expectedVersionFrom, playEtag, toPlayDto } from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

type Deps = Pick<UseCases, 'logPlay' | 'listGroupPlays' | 'getPlay' | 'updatePlay' | 'deletePlay'>;

const toDate = (value: string | undefined) => (value === undefined ? undefined : new Date(value));

export function playHandlers(useCases: Deps) {
  const listGroupPlays: Handler<'listGroupPlays'> = async (
    request,
  ): Promise<ResponseBody<'listGroupPlays', 200>> => {
    const page = await useCases.listGroupPlays.execute(requireActor(request), {
      groupId: request.params.groupId,
      ...request.query,
    });
    return { items: page.items.map(toPlayDto), nextCursor: page.nextCursor };
  };

  const logPlay: Handler<'logPlay'> = async (request, reply) => {
    const { playedAt, ...rest } = request.body;
    const view = await useCases.logPlay.execute(requireActor(request), {
      groupId: request.params.groupId,
      ...rest,
      playedAt: toDate(playedAt),
    });
    const body: ResponseBody<'logPlay', 201> = toPlayDto(view);
    return reply.status(201).header('etag', playEtag(view)).send(body);
  };

  const getPlay: Handler<'getPlay'> = async (request, reply) => {
    const view = await useCases.getPlay.execute(requireActor(request), request.params.playId);
    const body: ResponseBody<'getPlay', 200> = toPlayDto(view);
    return reply.header('etag', playEtag(view)).send(body);
  };

  const updatePlay: Handler<'updatePlay'> = async (request, reply) => {
    const { playedAt, ...rest } = request.body;
    const view = await useCases.updatePlay.execute(requireActor(request), {
      playId: request.params.playId,
      ...rest,
      playedAt: toDate(playedAt),
      expectedVersion: expectedVersionFrom(request.headers['if-match']),
    });
    const body: ResponseBody<'updatePlay', 200> = toPlayDto(view);
    return reply.header('etag', playEtag(view)).send(body);
  };

  const deletePlay: Handler<'deletePlay'> = async (request, reply) => {
    await useCases.deletePlay.execute(requireActor(request), request.params.playId);
    return reply.status(204).send();
  };

  return { listGroupPlays, logPlay, getPlay, updatePlay, deletePlay };
}
