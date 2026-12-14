export class Problem extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message)
  }
}
export const messageOf = (e: unknown) => (e instanceof Problem ? e.message : "服务异常，请查看后端日志")
