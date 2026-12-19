// These paths also define the direct links served by Cloudflare.
export const pageNames = {
  chat: "聊天消息",
  me: "我的",
  profile: "个人资料",
  contact: "联系人资料",
  files: "聊天文件",
  logs: "运行日志",
  nearby: "在线设备",
  history: "聊天记录",
  storage: "存储管理",
  settings: "系统设置",
  licenses: "开源许可",
  privacy: "隐私协议",
};

export type View = keyof typeof pageNames;
