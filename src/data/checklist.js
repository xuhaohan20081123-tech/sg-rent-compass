/**
 * Practical Singapore rental checks, written as prompts rather than legal
 * advice. Items are intentionally short enough to use during a viewing.
 */
export const checklistCategories = Object.freeze([
  Object.freeze({
    id: 'before-viewing',
    number: '01',
    title: Object.freeze({ en: 'Before Viewing', zh: '看房之前' }),
    intro: Object.freeze({
      en: 'Confirm who you are dealing with before spending time or money.',
      zh: '在花时间或付钱之前，先确认你在和谁打交道。',
    }),
    items: Object.freeze([
      Object.freeze({
        id: 'verify-lister',
        severity: 'critical',
        title: Object.freeze({
          en: 'Verify the lister and ownership',
          zh: '核实发布者与业主身份',
        }),
        detail: Object.freeze({
          en: 'Ask for the landlord’s ownership proof or the agent’s CEA registration number and check them through official channels.',
          zh: '要求查看业主产权证明，或房产经纪的 CEA 注册号码，并通过官方渠道核验。',
        }),
      }),
      Object.freeze({
        id: 'live-viewing',
        severity: 'critical',
        title: Object.freeze({
          en: 'View live before any payment',
          zh: '付款前必须实时看房',
        }),
        detail: Object.freeze({
          en: 'Insist on a live video call or in-person viewing. Do not pay a “reservation fee” from photos alone.',
          zh: '坚持实时视频或亲自看房；不要只凭照片支付所谓“预留费”。',
        }),
      }),
      Object.freeze({
        id: 'roommate-rules',
        severity: 'watch',
        title: Object.freeze({
          en: 'Clarify who lives in the unit',
          zh: '问清同住人数与身份',
        }),
        detail: Object.freeze({
          en: 'Ask who else stays there, their schedules, guest rules, and whether the landlord visits or keeps a room.',
          zh: '询问还有谁居住、作息、访客规则，以及业主是否同住或保留房间。',
        }),
      }),
      Object.freeze({
        id: 'written-quote',
        severity: 'watch',
        title: Object.freeze({
          en: 'Get the inclusion list in writing',
          zh: '把租金包含项目写清楚',
        }),
        detail: Object.freeze({
          en: 'Confirm rent, PUB, Wi-Fi, aircon servicing, cleaning, agent fees, and any per-use charges before viewing.',
          zh: '看房前确认租金、水电、网络、冷气保养、清洁、中介费及任何按次收费。',
        }),
      }),
      Object.freeze({
        id: 'door-to-door-commute',
        severity: 'watch',
        title: Object.freeze({
          en: 'Test the commute at your real class or work time',
          zh: '按真实上课或上班时间核对通勤',
        }),
        detail: Object.freeze({
          en: 'Estimate the actual walk, waiting, transfer, and ride time between the unit and your destination. A station name alone does not show the real walking distance.',
          zh: '估算从房源到目的地的实际步行、候车、换乘和乘车时间；附近有地铁站名，不代表步行距离很近。',
        }),
      }),
    ]),
  }),
  Object.freeze({
    id: 'lease-legal',
    number: '02',
    title: Object.freeze({ en: 'Lease & Legal', zh: '租约与法规' }),
    intro: Object.freeze({
      en: 'The tenancy should match the home you saw and Singapore’s occupancy rules.',
      zh: '租约内容应与实际看房一致，并符合新加坡居住人数规定。',
    }),
    items: Object.freeze([
      Object.freeze({
        id: 'occupancy-rules',
        severity: 'critical',
        title: Object.freeze({
          en: 'Check occupancy and eligibility rules',
          zh: '核对人数上限与出租资格',
        }),
        detail: Object.freeze({
          en: 'For HDB or private homes, confirm the landlord has approval and the total occupants stay within current HDB/URA rules.',
          zh: '无论 HDB 或私人住宅，都要确认业主已获准出租，且总居住人数符合现行 HDB/URA 规定。',
        }),
      }),
      Object.freeze({
        id: 'lease-parties',
        severity: 'critical',
        title: Object.freeze({
          en: 'Match names on the lease and title',
          zh: '核对租约姓名与产权人',
        }),
        detail: Object.freeze({
          en: 'Every tenant and the actual owner or authorised agent should be named. Never sign blank pages.',
          zh: '所有租客、实际业主或获授权经纪都应列名；不要签署任何空白页。',
        }),
      }),
      Object.freeze({
        id: 'inventory-clause',
        severity: 'critical',
        title: Object.freeze({
          en: 'Attach a dated inventory and photo list',
          zh: '附上注明日期的物品与照片清单',
        }),
        detail: Object.freeze({
          en: 'List furniture, keys, access cards, existing damage, and aircon units so checkout disputes have a baseline.',
          zh: '列明家具、钥匙、门禁卡、原有损坏和冷气机状态，为退租交接留下依据。',
        }),
      }),
      Object.freeze({
        id: 'diplomatic-notice',
        severity: 'watch',
        title: Object.freeze({
          en: 'Read notice, break, and renewal terms',
          zh: '读懂通知期、解约与续租条款',
        }),
        detail: Object.freeze({
          en: 'Check minimum stay, notice period, early-termination penalty, renewal option, and any diplomatic or hardship clause.',
          zh: '确认最短租期、提前通知期、提前解约责任、续租选项及外交或特殊解约条款。',
        }),
      }),
      Object.freeze({
        id: 'stamp-duty',
        severity: 'watch',
        title: Object.freeze({
          en: 'Agree who files and pays stamp duty',
          zh: '约定谁申报及支付印花税',
        }),
        detail: Object.freeze({
          en: 'For a typical residential lease of up to four years, the estimate is 0.4% of total rent. Stamp the lease promptly.',
          zh: '一般不超过四年的住宅租约，印花税约为租期内总租金的 0.4%；签约后应及时申报。',
        }),
      }),
    ]),
  }),
  Object.freeze({
    id: 'fees-utilities',
    number: '03',
    title: Object.freeze({ en: 'Fees & Utilities', zh: '费用与公用事业' }),
    intro: Object.freeze({
      en: 'Small monthly extras and unclear refund rules become expensive over a year.',
      zh: '每月的小额附加费与模糊的退款规则，一年下来可能很贵。',
    }),
    items: Object.freeze([
      Object.freeze({
        id: 'itemized-fees',
        severity: 'critical',
        title: Object.freeze({
          en: 'Request an itemized fee schedule',
          zh: '索取逐项列明的费用表',
        }),
        detail: Object.freeze({
          en: 'Separate rent, agent commission, GST, admin fee, utilities cap, late fees, and repair charges. Written numbers only.',
          zh: '分别列出租金、中介佣金、GST、管理费、水电上限、滞纳金和维修费；只接受书面数字。',
        }),
      }),
      Object.freeze({
        id: 'deposit-terms',
        severity: 'critical',
        title: Object.freeze({
          en: 'Document deposit amount and return timing',
          zh: '写明押金金额与退还时限',
        }),
        detail: Object.freeze({
          en: 'State the deposit months, permitted deductions, normal wear-and-tear treatment, and refund deadline in the lease.',
          zh: '在租约中写明押金月数、可扣项目、正常损耗如何处理及退款期限。',
        }),
      }),
      Object.freeze({
        id: 'pub-split',
        severity: 'critical',
        title: Object.freeze({
          en: 'Set a fair PUB split or metered amount',
          zh: '明确水电分摊或计量方式',
        }),
        detail: Object.freeze({
          en: 'Ask for the recent bill, per-person split formula, aircon surcharge, and what happens when the cap is reached.',
          zh: '查看近期账单，问清按人头分摊公式、冷气附加费，以及超过上限时如何计算。',
        }),
      }),
      Object.freeze({
        id: 'aircon-service',
        severity: 'watch',
        title: Object.freeze({
          en: 'Agree aircon servicing ownership',
          zh: '约定冷气保养由谁负责',
        }),
        detail: Object.freeze({
          en: 'Clarify quarterly servicing cost, who books the contractor, and who pays for gas top-ups or repairs.',
          zh: '明确每季度保养费用、由谁预约技师，以及加冷媒或维修由谁承担。',
        }),
      }),
      Object.freeze({
        id: 'minor-repairs',
        severity: 'watch',
        title: Object.freeze({
          en: 'Agree a minor-repair threshold',
          zh: '约定小额维修责任门槛',
        }),
        detail: Object.freeze({
          en: 'Decide who pays for small faults, how urgent repairs are approved, and whether unrepaired items reduce rent.',
          zh: '约定小额故障由谁支付、紧急维修如何审批，以及未修项目能否减租。',
        }),
      }),
    ]),
  }),
  Object.freeze({
    id: 'handover',
    number: '04',
    title: Object.freeze({ en: 'Handover', zh: '入住与退租交接' }),
    intro: Object.freeze({
      en: 'A careful move-in record protects both sides at checkout.',
      zh: '入住时做足记录，退租时双方都更有保障。',
    }),
    items: Object.freeze([
      Object.freeze({
        id: 'condition-evidence',
        severity: 'critical',
        title: Object.freeze({
          en: 'Capture timestamped photos and video',
          zh: '拍摄带日期的照片与视频',
        }),
        detail: Object.freeze({
          en: 'Record walls, mattress, furniture, stains, odours, locks, and each aircon unit before moving belongings in.',
          zh: '搬入个人物品前，记录墙面、床垫、家具、污渍、异味、门锁和每台冷气机。',
        }),
      }),
      Object.freeze({
        id: 'keys-access',
        severity: 'critical',
        title: Object.freeze({
          en: 'Count keys, cards, and access devices',
          zh: '清点钥匙、门禁卡与门锁设备',
        }),
        detail: Object.freeze({
          en: 'List every physical key and access card. Confirm replacement charges and whether smart-lock codes will be reset.',
          zh: '列明每把实体钥匙和门禁卡，确认遗失补办费用，并确认智能门锁密码会否重置。',
        }),
      }),
      Object.freeze({
        id: 'meter-readings',
        severity: 'watch',
        title: Object.freeze({
          en: 'Photograph starting meter readings',
          zh: '拍下入住时的水电表读数',
        }),
        detail: Object.freeze({
          en: 'Record electricity, water, and gas readings on move-in day, with a timestamp and both parties’ acknowledgement.',
          zh: '入住当天记录电表、水表和燃气表读数，并让双方确认时间与数字。',
        }),
      }),
      Object.freeze({
        id: 'receipts',
        severity: 'critical',
        title: Object.freeze({
          en: 'Pay only against a signed receipt',
          zh: '只凭签署收据付款',
        }),
        detail: Object.freeze({
          en: 'Use traceable payment methods. A receipt should show payer, payee, property address, amount, date, and purpose.',
          zh: '使用可追踪的付款方式；收据应注明付款人、收款人、地址、金额、日期和用途。',
        }),
      }),
      Object.freeze({
        id: 'utilities-transfer',
        severity: 'watch',
        title: Object.freeze({
          en: 'Confirm utilities and account arrangements',
          zh: '确认水电账户与过户安排',
        }),
        detail: Object.freeze({
          en: 'Know whose name is on each account, how bills are shared, and who closes or transfers accounts at checkout.',
          zh: '明确各账户登记在谁名下、账单如何分摊，以及退租时由谁结清或过户。',
        }),
      }),
    ]),
  }),
]);

export const allChecklistItems = Object.freeze(
  checklistCategories.flatMap((category) => category.items),
);

export const checklistItemIds = Object.freeze(
  allChecklistItems.map((item) => item.id),
);
