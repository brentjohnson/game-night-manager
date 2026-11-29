import type { GetCurrentUser } from '../../application/users/get-current-user.js';
import type { UpdateCurrentUser } from '../../application/users/update-current-user.js';
import { toUserDto } from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

export function meHandlers(useCases: {
  getCurrentUser: GetCurrentUser;
  updateCurrentUser: UpdateCurrentUser;
}) {
  const getMe: Handler<'getMe'> = async (request): Promise<ResponseBody<'getMe', 200>> => {
    const user = await useCases.getCurrentUser.execute(requireActor(request));
    return toUserDto(user);
  };

  const updateMe: Handler<'updateMe'> = async (request): Promise<ResponseBody<'updateMe', 200>> => {
    const user = await useCases.updateCurrentUser.execute(requireActor(request), request.body);
    return toUserDto(user);
  };

  return { getMe, updateMe };
}
