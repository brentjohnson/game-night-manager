import type { LookupUser } from '../../application/users/lookup-user.js';
import { toPublicUserDto } from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

export function userHandlers(useCases: { lookupUser: LookupUser }) {
  const lookupUser: Handler<'lookupUser'> = async (
    request,
  ): Promise<ResponseBody<'lookupUser', 200>> => {
    const user = await useCases.lookupUser.execute(requireActor(request), request.query);
    return toPublicUserDto(user);
  };

  return { lookupUser };
}
