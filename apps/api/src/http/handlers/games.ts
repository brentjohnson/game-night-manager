import type { UseCases } from '../../use-cases.js';
import { toGameDto } from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

export function gameHandlers(
  useCases: Pick<UseCases, 'searchGames' | 'getGame' | 'createCustomGame'>,
) {
  const searchGames: Handler<'searchGames'> = async (
    request,
  ): Promise<ResponseBody<'searchGames', 200>> => {
    const games = await useCases.searchGames.execute(requireActor(request), request.query);
    return { items: games.map(toGameDto) };
  };

  const getGame: Handler<'getGame'> = async (request): Promise<ResponseBody<'getGame', 200>> =>
    toGameDto(await useCases.getGame.execute(requireActor(request), request.params.gameId));

  const createCustomGame: Handler<'createCustomGame'> = async (request, reply) => {
    const game = await useCases.createCustomGame.execute(requireActor(request), request.body);
    const body: ResponseBody<'createCustomGame', 201> = toGameDto(game);
    return reply.status(201).send(body);
  };

  return { searchGames, getGame, createCustomGame };
}
