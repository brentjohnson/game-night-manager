import type { UseCases } from '../../use-cases.js';
import { toDashboardDto, toNotificationDto } from '../mappers.js';
import type { Handler, ResponseBody } from '../openapi-types.js';
import { requireActor } from '../security.js';

export function notificationHandlers(
  useCases: Pick<UseCases, 'getDashboard' | 'listMyNotifications' | 'markNotificationsRead'>,
) {
  const getDashboard: Handler<'getDashboard'> = async (
    request,
  ): Promise<ResponseBody<'getDashboard', 200>> =>
    toDashboardDto(await useCases.getDashboard.execute(requireActor(request)));

  const listMyNotifications: Handler<'listMyNotifications'> = async (
    request,
  ): Promise<ResponseBody<'listMyNotifications', 200>> => {
    const page = await useCases.listMyNotifications.execute(requireActor(request), request.query);
    return { ...page, items: page.items.map(toNotificationDto) };
  };

  const markNotificationsRead: Handler<'markNotificationsRead'> = async (
    request,
  ): Promise<ResponseBody<'markNotificationsRead', 200>> => {
    const body = request.body;
    const which = 'ids' in body ? body.ids : 'all';
    const unreadCount = await useCases.markNotificationsRead.execute(requireActor(request), which);
    return { unreadCount };
  };

  return { getDashboard, listMyNotifications, markNotificationsRead };
}
