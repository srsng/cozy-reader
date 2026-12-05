/**
 * 用户快捷键规则的持久化形状。类型归属 settings（settings.json 结构），
 * interaction/kernel/keybindings 通过 type-only import 消费，不反向持有。
 * payload/args 的递归 JSON 形状与 kernel CommandPayload 结构一致。
 */
export type UserKeybindingPayload =
    | boolean
    | number
    | string
    | null
    | undefined
    | UserKeybindingPayload[]
    | { [key: string]: UserKeybindingPayload };

export type UserKeybindingRule =
    | {
          id: string;
          disabled: true;
      }
    | {
          id: string;
          commandScope?: string;
          commandId: string;
          key: string;
          when?: string;
          allowInTextInput?: boolean;
          allowWhenDialogOpen?: boolean;
          allowWhenCommandPaletteOpen?: boolean;
          payload?: UserKeybindingPayload;
          args?: UserKeybindingPayload[];
          disabled?: false;
      };

export type KeybindingSettings = {
    rules: UserKeybindingRule[];
};

export const DefaultKeybindingSettings: KeybindingSettings = {
    rules: []
};
