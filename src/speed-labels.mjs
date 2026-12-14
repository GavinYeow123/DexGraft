// Normalize legacy callers at the data boundary. The renderer receives the
// canonical sentinel separately from its translated display name.
export const MULTI_MODEL='multi-model';
export const isMultiModel=name=>name===MULTI_MODEL || name==='多模型';

// Compatibility for local consumers of measure(). Never project diagnostic
// text through the bridge or use this field for decisions.
const legacy={
  NO_CLOCK:'缺少同响应计时', NO_STREAM:'缺少同响应流式计时',
  CONFLICT:'响应归属不明或记录冲突', FAILED:'请求失败或中止',
  ZERO_OUTPUT:'输出为零', INVALID_OUTPUT:'缺少有效输出量',
  INVALID_CLOCK:'同响应计时无效或冲突', INVALID_WHOLE:'请求全程计时无效',
  BUFFERED_TAIL:'疑似集中释放', TOO_SHORT:'流式不足 500 ms 或输出不足 20 Token'
};
export function legacyReason(code,basis) {
  return code?legacy[code]+(basis==='whole'?'，采用请求全程':''):null;
}
