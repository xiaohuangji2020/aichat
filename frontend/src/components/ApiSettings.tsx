interface Props {
  onClose: () => void
}

export default function ApiSettings({ onClose }: Props) {
  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-panel" onClick={e => e.stopPropagation()}>
        <div className="settings-header">
          <span>API 设置</span>
          <button className="settings-close" onClick={onClose}>✕</button>
        </div>
        <div className="settings-body">
          <p className="settings-note">
            API 地址和 Key 已迁移到后端环境变量中配置，前端不再保存密钥。
          </p>
          <label>
            <span>后端接口</span>
            <input type="text" value="/api" readOnly />
          </label>
        </div>
        <div className="settings-footer">
          <button className="settings-save" onClick={onClose}>知道了</button>
        </div>
      </div>
    </div>
  )
}
