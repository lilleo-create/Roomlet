import {canAccess, type Permission} from '../permissions.ts';

type Step = {anchor: string; title: string; description: string};
type Guide = {
  title: string;
  href: string;
  permission?: Permission;
  anyPermission?: readonly Permission[];
  allPermissions?: readonly Permission[];
  ownerOnly?: true;
  insideForm?: true;
  inlineHelp?: true;
  requiredAnchor?: string;
  instructions: readonly string[];
  steps: readonly Step[];
};
const step = (anchor: string, title: string, description: string): Step => ({anchor, title, description});

export const guides = {
  economy: {
    title:'Экономика изделия и заказа',href:'/studio/products',permission:'finances',insideForm:true,inlineHelp:true,requiredAnchor:'economy-input',
    instructions:['В изделии или предложении раскройте «Экономика»: сначала видны основные суммы. Заполнение необязательно, данные закрыты от покупателя.','Нажмите «Изменить расчёт» или «Добавить расходы и время». Укажите материалы и общее время. Индивидуальная ставка и другие расходы раскрываются отдельно; общая ставка — в «Настройки → Стоимость вашего труда».','«Состав расчёта» показывает расходы, время и пояснение формул. Пустые поля означают, что данных нет.','Расчёт изделия сохраняется вместе с карточкой. В предложении расчёт сохраняется вместе с условиями: снимок останется в истории.','После готовности можно указать общие фактические расходы и время. План и дневные записи не перезаписываются.'],
    steps:[step('economy-input','Оцените затраты','Достаточно материалов, общего времени и желаемой ставки. Дополнительные поля можно пропустить.'),step('economy-result','Проверьте результат','Показатель учитывает только указанные расходы. Это не чистая прибыль и не подтверждение оплаты.')],
  },
  welcome: {
    title: 'Знакомство со Studio', href: '/studio',
    instructions: ['Начните с раздела «Сегодня», чтобы увидеть текущие задачи.', 'Открывайте нужный раздел через меню мастерской.', 'В разделе «Ещё» найдите «Помощь» и вернитесь к подсказкам в любое время.'],
    steps: [
      step('nav-today','Сегодня','Здесь видно, что требует внимания и что запланировано на день.'),
      step('nav-calendar','Календарь','Здесь видны загрузка, события и личное время.'),
      step('nav-orders','Заказы','Откройте заказ, чтобы проверить условия и увидеть следующий шаг.'),
      step('nav-products','Изделия','Здесь создают карточки и обновляют то, что видно в магазине.'),
      step('nav-more','Ещё','Здесь находятся дополнительные разделы по вашим правам и помощь.'),
    ],
  },
  today: {
    title: 'Задачи на сегодня', href: '/studio',
    instructions: ['Проверьте, что требует внимания.', 'Откройте нужную задачу, если такая есть.', 'Сверьтесь с датой. Если вам доступен календарь, проверьте также план дня.'],
    steps: [
      step('today-attention','Требуют внимания','Отсюда можно перейти к срочным задачам, если они есть.'),
      step('today-date','Дата мастерской','Задачи и план дня привязаны к дате в часовом поясе мастерской.'),
      step('today-plan','План дня','Здесь видны запланированные работы, встречи и личное время.'),
    ],
  },
  products: {
    title: 'Создание и публикация изделия', href: '/studio/products/new', permission: 'products', requiredAnchor: 'product-description', inlineHelp: true,
    instructions: ['В разделе «Изделия» откройте нужную работу или выберите «Добавить изделие».', 'Добавьте название, описание, категорию и фотографии. Первый снимок станет обложкой.', 'Укажите цену и число готовых экземпляров. При необходимости отметьте изготовление под заказ.', 'Сохраните черновик или выберите «Опубликовано» и сохраните карточку.'],
    steps: [
      step('product-description','Карточка изделия','Добавьте название, описание и категорию, чтобы покупателю было проще найти и понять работу.'),
      step('product-photos','Фотографии','Добавьте снимки. Первое фото станет обложкой в магазине.'),
      step('product-price','Цена и наличие','Укажите цену и число готовых экземпляров. Отметьте изготовление под заказ, если оно доступно.'),
      step('product-publish','Публикация','Изделие появится на витрине после выбора статуса «Опубликовано» и сохранения. Черновик видит команда.'),
    ],
  },
  schedule: {
    title: 'Рабочее время', href: '/studio/settings?section=schedule', permission: 'settings', inlineHelp: true,
    instructions: ['Отметьте рабочие дни.', 'Задайте общие часы или настройте каждый день отдельно.', 'Выберите запас на упаковку и другие дела.', 'Проверьте доступное время на неделю и сохраните график.'],
    steps: [
      step('schedule-days','Рабочие дни','Выберите дни, в которые можно планировать работу мастерской.'),
      step('schedule-hours','Рабочие часы','Укажите количество часов в день для расчёта загрузки.'),
      step('schedule-buffer','Запас времени','Этот запас остаётся свободным для упаковки, общения и других дел.'),
    ],
  },
  calendar: {
    title: 'Календарь мастерской', href: '/studio/calendar', permission: 'calendar',
    instructions: ['Выберите неделю или месяц и перейдите к нужному дню.', 'Проверьте загрузку и список событий этого дня.', 'При необходимости добавьте событие или откройте «Личное время».'],
    steps: [
      step('calendar-period','Период','Переключайтесь между неделей и месяцем, чтобы оценить загрузку.'),
      step('calendar-load','Загрузка','Здесь показано, сколько времени уже занято и сколько ещё можно выделить на заказы.'),
      step('calendar-events','События','Здесь можно добавить работу или встречу. Планы заказов появляются в календаре после сохранения.'),
      step('calendar-personal','Личное время','Заблокируйте время для своих дел, чтобы его не учитывали при планировании заказов.'),
    ],
  },
  orders: {
    title: 'Список заказов', href: '/studio/orders', permission: 'orders', requiredAnchor: 'orders-next',
    instructions: ['Начните с активных заказов или откройте завершённые.', 'Посмотрите группу «Требуют внимания», если она есть.', 'Прочитайте следующий шаг и откройте нужный заказ.'],
    steps: [
      step('orders-tabs','Списки заказов','Переключайтесь между активными и завершёнными заказами.'),
      step('orders-groups','Группы заказов','Активные заказы сгруппированы по тому, кто сейчас должен действовать и началась ли работа.'),
      step('orders-next','Следующий шаг','В строке заказа есть подсказка о том, что нужно сделать или чего мастерская ждёт.'),
    ],
  },
  'first-order': {
    title: 'Первый заказ', href: '/studio/orders', permission: 'orders', requiredAnchor: 'first-order-summary', inlineHelp: true,
    instructions: ['Откройте заказ и проверьте изделие и текущее состояние.', 'Откройте переписку, если она доступна, и согласуйте детали.', 'Следуйте подсказке о следующем действии. Условия оплаты зависят от заказа.', 'Сверьте изготовление и способ получения в карточке. Отмечайте этапы после выполнения.'],
    steps: [
      step('first-order-summary','Карточка заказа','Здесь видны изделие, способ оформления и сумма заказа.'),
      step('first-order-chat','Обсуждение','Эта кнопка открывает переписку по заказу. Уточните детали в том же обсуждении.'),
      step('first-order-steps','Следующий шаг','Выполните доступное действие, указанное здесь. Когда состояние изменится, здесь появится следующий шаг.'),
      step('first-order-terms','Условия','Здесь можно сверить предложенные или уже согласованные цену, срок и предоплату.'),
      step('first-order-payment','Оплата','Раскройте раздел, чтобы сверить согласованные суммы и поступления.'),
      step('first-order-production','Изготовление','Здесь можно сверить срок готовности и состояние плана изготовления.'),
      step('first-order-handover','Получение','Здесь хранятся договорённости о способе и дате передачи.'),
    ],
  },
  projects: {
    title: 'Индивидуальные проекты', href: '/studio/projects', permission: 'customers', requiredAnchor: 'projects-proposal',
    instructions: ['Откройте поступившее обращение.', 'Когда можно подготовить предложение, внесите цену, срок и условия, затем сохраните версию.', 'Проверьте результат согласования в карточке проекта.'],
    steps: [
      step('projects-heading','Обращения','В этом разделе появляются заявки на индивидуальные изделия.'),
      step('projects-list','Работа над проектом','Здесь можно найти проект, увидеть его состояние и открыть детали.'),
      step('projects-proposal','Предложение','Уточните детали. Затем подготовьте цену, дату готовности и условия оплаты для согласования с покупателем.'),
    ],
  },
  'projects-conversion': {
    title: 'Заказ из согласованного проекта', href: '/studio/projects', allPermissions: ['customers','orders'], inlineHelp: true, requiredAnchor: 'projects-convert',
    instructions: ['Откройте проект с принятыми условиями, где доступно создание заказа.', 'Проверьте согласованный способ получения. Для курьера укажите адрес.', 'Создайте связанный заказ и откройте его карточку. Переписка сохранится.'],
    steps: [
      step('projects-handover','Способ получения','Укажите способ, который подтвердил покупатель. Если выбран курьер, внесите адрес доставки.'),
      step('projects-convert','Связанный заказ','Создаётся заказ по согласованному предложению. Переписка останется в том же обсуждении.'),
    ],
  },
  terms: {
    title: 'Согласование условий', href: '/studio/orders', anyPermission: ['orders','customers'], insideForm: true,
    instructions: ['Откройте доступную форму предложения в заказе или проекте.', 'Укажите итоговую цену и дату готовности.', 'Выберите долю предоплаты и проверьте обе суммы.', 'Сохраните версию. Новые условия должен подтвердить покупатель.'],
    steps: [
      step('terms-price','Итоговая цена','Укажите цену, которую подтвердит покупатель.'),
      step('terms-timing','Дата готовности','Укажите срок, который можете выполнить.'),
      step('terms-prepayment','Доля предоплаты','Выберите, сколько требуется до изготовления. Проверьте сумму до начала работы и остаток перед передачей.'),
    ],
  },
  payment: {
    title: 'Запрос тестовой оплаты', href: '/studio/orders', ownerOnly: true, insideForm: true,
    instructions: ['Откройте доступный запрос в оплате тестового заказа.', 'Выберите назначение и проверьте рассчитанную сумму.', 'При необходимости уточните текст и проверьте предпросмотр.', 'Выполните отправку и проверьте её статус.'],
    steps: [
      step('payment-amount','Назначение и сумма','Сверьте сумму с условиями. Studio рассчитывает её по выбранному назначению платежа.'),
      step('payment-message','Сообщение','Добавьте нужное пояснение к запросу.'),
      step('payment-preview','Предпросмотр','Проверьте, что увидит покупатель.'),
      step('payment-send','Отправка','После отправки проверьте статус доставки в этом же окне.'),
    ],
  },
  manufacture: {
    title: 'План изготовления', href: '/studio/orders', permission: 'calendar', insideForm: true, requiredAnchor: 'manufacture-hours',
    instructions: ['Откройте доступный план изготовления из карточки заказа или существующей работы в календаре.', 'Распределите нужное количество часов по рабочим дням.', 'Проверьте итоговое время и сохраните план.', 'При необходимости откройте существующий план и перенесите часы на свободные дни.'],
    steps: [
      step('manufacture-hours','Часы по дням','Распределите время ползунками по свободным дням. Изменение одного дня сохраняет выбранные часы остальных дней.'),
      step('manufacture-save','Сохранение','После сохранения часы появятся в календаре.'),
      step('manufacture-move','Перенос часов','Переключите неделю, чтобы найти свободный день для переноса.'),
    ],
  },
  messages: {
    title: 'Сообщения Studio и Telegram', href: '/studio/messages', permission: 'customers',
    instructions: ['Откройте «Сообщения» и проверьте, кому нужен ответ.', 'Выберите переписку и проверьте, к какому заказу или проекту она относится.', 'Если ответ доступен, напишите в Studio. В рабочей теме Telegram используйте «Ответить» на сообщении покупателя.'],
    steps: [
      step('messages-inbox','Список переписок','Здесь появляются обсуждения заказов и проектов. Откройте нужное, чтобы увидеть историю.'),
      step('messages-heading','Нужен ответ','В списке есть отдельный фильтр переписок, ожидающих ответа.'),
      step('messages-telegram','Статус Telegram','Здесь видно, подключена ли переписка к Telegram.'),
    ],
  },
  'messages-reply': {
    title: 'Ответ покупателю', href: '/studio/messages', permission: 'customers', inlineHelp: true, requiredAnchor: 'messages-reply',
    instructions: ['Выберите переписку, где доступен ответ покупателю.', 'Сверьте заказ или проект, к которому относится обсуждение.', 'Напишите ответ в Studio и проверьте статус доставки. В теме Telegram используйте «Ответить» на сообщении покупателя.'],
    steps: [
      step('messages-dialogue','Обсуждение','Проверьте, к какому заказу или проекту относится переписка. История видна под заголовком.'),
      step('messages-reply','Ответ покупателю','Текст ответа сохраняется в Studio. После подтверждения доставки копия появится в рабочей теме.'),
    ],
  },
  handover: {
    title: 'Доставка и самовывоз', href: '/studio/orders', permission: 'orders', insideForm: true,
    instructions: ['Уточните с покупателем способ получения. В оплате тестового заказа предложите стоимость доставки.', 'Дождитесь подтверждения стоимости покупателем в Telegram или карточке заказа. После этого доступен запрос отдельной оплаты доставки.', 'Сверьте оплату и способ получения. Подтвердите передачу после фактического получения изделия.'],
    steps: [
      step('handover-method','Способ получения','Выберите согласованный способ: самовывоз или курьер.'),
      step('handover-details','Детали получения','Для курьера укажите адрес. При необходимости добавьте комментарий к передаче.'),
      step('handover-save','Подтверждение передачи','Подтверждайте после фактического получения. Заказ перейдёт в завершённые.'),
      step('handover-cost','Стоимость доставки','Предложите стоимость покупателю. Она учитывается отдельно от цены изделия.'),
      step('handover-cost-save','Согласование стоимости','После сохранения покупателю доступны условия доставки. Запрос оплаты появится только после его подтверждения.'),
    ],
  },
  refund: {
    title: 'Тестовый возврат', href: '/studio/orders', ownerOnly: true, insideForm: true,
    instructions: ['Откройте оплату тестового заказа и найдите подтверждённое поступление.', 'Проверьте назначение и укажите сумму полного или частичного возврата.', 'Подтвердите возврат и проверьте результат в истории оплаты.'],
    steps: [
      step('refund-purpose','Какой платёж возвращается','Сверьте назначение поступления. Возврат относится к выбранному платежу.'),
      step('refund-amount','Сумма возврата','Укажите всю доступную сумму или её часть.'),
      step('refund-submit','Последствия','После подтверждения возврат появится в истории и изменит полученную сумму по заказу.'),
    ],
  },
  team: {
    title: 'Роли и права команды', href: '/studio/team', permission: 'team',
    instructions: ['Откройте список участников.', 'Выберите участника и проверьте роль и разрешения.', 'Если изменения вам доступны, проверьте новые права и подтвердите их.'],
    steps: [
      step('team-members','Участники','Откройте человека, чтобы посмотреть его роль и доступы.'),
      step('team-add','Доступ к мастерской','Здесь можно добавить участника, который уже зарегистрирован.'),
      step('team-history','История доступа','Сверьте, кто изменил роль или разрешения и когда.'),
    ],
  },
  integrations: {
    title: 'Интеграции мастерской', href: '/studio/settings?section=communications', permission: 'settings',
    instructions: ['Откройте настройки общения и проверьте подключение группы Telegram.', 'Сверьте правила ответов покупателям в рабочих темах.', 'Если требуется, проверьте контакт поддержки в дополнительных контактах.'],
    steps: [
      step('integration-telegram','Telegram','Интеграция связывает переписку заказа или проекта с отдельной рабочей темой.'),
      step('integration-contacts','Контакты','Здесь хранятся дополнительные контакты поддержки, видимые в магазине.'),
      step('integration-payment','ЮKassa','Закрытая проверка позволяет владельцу проверить оплату тестового заказа. Реальные платежи выключены.'),
    ],
  },
} satisfies Record<string, Guide>;

export type GuideId = keyof typeof guides;
export type GuideStatus = 'completed' | 'skipped';
export type GuideProgress = Partial<Record<GuideId, GuideStatus>>;
// Existing progress also identifies returning staff who used the earlier guide system.
export function shouldOfferWelcome(progress: GuideProgress | null, offered: boolean) {
  return progress !== null && Object.keys(progress).length === 0 && !offered;
}
export const guideIds = Object.keys(guides) as GuideId[];
export const isGuideId = (id: string): id is GuideId => Object.hasOwn(guides, id);

export function canUseGuide(id: GuideId, role: string, permissions: readonly string[]) {
  const guide: Guide = guides[id];
  if (!['owner','admin','maker'].includes(role)) return false;
  if (guide.ownerOnly) return role === 'owner';
  if (guide.anyPermission) return guide.anyPermission.some(permission => canAccess(role, permissions, permission));
  if (guide.allPermissions) return guide.allPermissions.every(permission => canAccess(role, permissions, permission));
  return !guide.permission || canAccess(role, permissions, guide.permission);
}

export function guideConfig(id: GuideId,role?:string,permissions:readonly string[]=[]): Guide {
  if(id==='manufacture'&&role&&!canAccess(role,permissions,'orders')){
    return {...guides.manufacture,instructions:[
      'В календаре откройте своё внутреннее задание и нажмите «Изменить план». Для нового задания выберите «Добавить событие» → «Изготовление» → «Внутреннее задание».',
      ...guides.manufacture.instructions.slice(1),
    ]};
  }
  return guides[id];
}

export function guideHelpHref(id: GuideId, role: string, permissions: readonly string[]) {
  if (!canAccess(role,permissions,'orders')) {
    if (id === 'terms') return '/studio/projects';
    if (id === 'manufacture') return '/studio/calendar';
  }
  return guideConfig(id).href;
}

export function resolveGuideReplay(id: string | null, role: string, permissions: readonly string[], available: (id: GuideId) => boolean) {
  if (!id || !isGuideId(id) || !canUseGuide(id,role,permissions)) return;
  return {id,ready:available(id)};
}

export function guideProgressWrite(
  account: {user:{id:string};role:string;permissions:readonly string[]},
  expectedAccount: string, id: string, status: string,
) {
  if (account.user.id !== expectedAccount || !isGuideId(id) || !canUseGuide(id,account.role,account.permissions)) return;
  if (status !== 'completed' && status !== 'skipped') return;
  return {user_id:account.user.id,guide_id:id,status};
}

export function visibleGuideSteps(id: GuideId, exists: (anchor: string) => boolean) {
  const guide = guideConfig(id);
  if (guide.requiredAnchor && !exists(guide.requiredAnchor)) return [];
  return guide.steps.filter(({anchor}) => exists(anchor));
}
