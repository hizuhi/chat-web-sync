/**
 * 微讯网页版 初始联系人列表与日常会话数据
 */

window.CHAT_DATA = {
  contacts: [
    {
      id: "mom",
      name: "妈妈",
      avatarText: "妈",
      avatarBg: "#e17055",
      unread: 0,
      typing: false,
      lastTime: "18:17",
      messages: [
        { id: "m-t1", kind: "time", text: "昨天 19:42" },
        { id: "m-1", from: "other", kind: "text", text: "明天我去南京看你小姨，晚上的高铁回来，大概十一点多到家" },
        { id: "m-2", from: "me", kind: "text", text: "好，到了小区门口发消息我下楼接你" },
        { id: "m-t2", kind: "time", text: "今天 18:15" },
        { id: "m-3", from: "other", kind: "text", text: "晚上记得把冰箱第二层的排骨汤热了喝，别老点外卖" },
        { id: "m-4", from: "me", kind: "text", text: "知道啦，一会儿就热" },
      ],
    },
    {
      id: "neighbor",
      name: "对门林姐 (401)",
      avatarText: "林",
      avatarBg: "#7d6bc7",
      unread: 0,
      typing: false,
      lastTime: "昨天",
      messages: [
        { id: "n-t1", kind: "time", text: "昨天 20:11" },
        { id: "n-1", from: "other", kind: "text", text: "小伙子在家吗？你们家宽带今晚是不是也有点卡呀" },
        { id: "n-2", from: "me", kind: "text", text: "我这边看着还行，要不重启下光猫试试" },
        { id: "n-3", from: "other", kind: "text", text: "哎好，重启完果然好了，谢谢哈" },
      ],
    },
    {
      id: "family",
      name: "相亲相爱一家人 (4)",
      avatarText: "家",
      avatarBg: "#3b9c8c",
      unread: 0,
      typing: false,
      lastTime: "16:40",
      messages: [
        { id: "f-t1", kind: "time", text: "今天 12:08" },
        { id: "f-1", from: "other", sender: "爸爸", kind: "text", text: "天气转凉了，晚上睡觉记得关好阳台窗户，别着凉" },
        { id: "f-2", from: "other", sender: "表姐", kind: "text", text: "这周末中午聚餐定好哪家馆子了吗" },
        { id: "f-3", from: "other", sender: "妈妈", kind: "text", text: "等我明晚从南京回来再定，先把群里人都拉齐" },
      ],
    },
    {
      id: "helper",
      name: "文件传输助手",
      avatarText: "传",
      avatarBg: "#07c160",
      unread: 0,
      typing: false,
      lastTime: "19:05",
      messages: [
        { id: "h-t1", kind: "time", text: "昨天 23:10" },
        { id: "h-1", from: "me", kind: "text", text: "周五前把方案第二版发给组长" },
        { id: "h-t2", kind: "time", text: "今天 14:22" },
        { id: "h-2", from: "me", kind: "text", text: "买洗衣液、抽纸、垃圾袋" },
        { id: "h-3", from: "me", kind: "text", text: "水表月底抄表，记得拍张照" },
      ],
    },
    {
      id: "parcel",
      name: "丰巢驿站通知",
      avatarText: "递",
      avatarBg: "#d4882a",
      unread: 0,
      typing: false,
      lastTime: "15:18",
      messages: [
        { id: "p-t1", kind: "time", text: "今天 15:18" },
        {
          id: "p-1",
          from: "other",
          kind: "text",
          text: "【取件通知】您的包裹已存放至 4 号楼北侧丰巢柜，取件码 84-2091，请及时凭码领取。",
        },
      ],
    },
  ],
};
