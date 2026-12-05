package lab.elcross.sodiumpet

/** 时长与轮询间隔：避免在各处散落裸数字。 */
internal object PetTiming {
    const val SECOND_MS = 1000L
    const val MINUTE_MS = 60_000L
    const val HOUR_MS = 60 * MINUTE_MS
    /** 启动受权/服务拉起期间的快速轮询 */
    const val POLL_ACTIVE_MS = 150L
    /** 空闲状态下的轮询间隔 */
    const val POLL_IDLE_MS = SECOND_MS
    /** 桌面服务的心跳间隔 */
    const val HEARTBEAT_MS = SECOND_MS
    /** 从授权返回后等待桌宠启动的超时时间 */
    const val START_TIMEOUT_MS = 15_000L
}

/** requestCodes */
internal object PetRequest {
    const val POST_NOTIFICATIONS = 42
}
