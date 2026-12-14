import { spring, type WireOptions } from './trade'

export type FeedbackQuestion = {
  question_id: string
  e_id: string
  question_author_id: string
  question_author: string
  question_time: number
  question_content: string
  question_title: string | null
  question_type: number
  urgency_degree: number
  is_solved: 0 | 1
  keyword: string | null
  browse_count: number
  praise_count: number
  remark: string | null
  is_del: 0 | 1
}
export type FeedbackReply = {
  reply_id: string
  reply_group_id: string
  reply_question_id: string
  reply_level: 0 | 1
  replier_id: string
  replier_name: string
  be_replied_person_id: string
  be_replied_person_name: string
  reply_time: number | string
  reply_content: string
  remark: string | null
  is_del: 0 | 1
}
export type FeedbackPage<T> = { total: number; rows: T[] }
export type FeedbackDetail = FeedbackPage<FeedbackReply> & { question: FeedbackQuestion }
type Wrote = { status: 1; reply_id: string; is_solved: 0 | 1 }
const admin = '/Admin/CustomerServiceRequest/'
const home = '/Home/MemberHandle/'
const pageFields = (page: number) => ({
  page: String(page),
  rows: '10',
  order: 'desc',
  sort: 'question_time',
})

export function feedbackDesk(options: WireOptions) {
  const send = spring(options)
  const post = <T>(op: string, data: Record<string, string>) =>
    send<T>(admin + op, new URLSearchParams(data))
  return {
    list: (
      page: number,
      searchcondition: string,
      searchcontent: string,
      sort = 'question_time',
      order = 'desc',
    ) =>
      post<FeedbackPage<FeedbackQuestion>>(
        searchcontent ? 'searchOnlineQuestion' : 'getOnlineQuestion',
        {
          ...pageFields(page),
          sort,
          order,
          ...(searchcontent ? { searchcondition, searchcontent } : {}),
        },
      ),
    replies: (qid: string) => post<FeedbackReply[]>('getQuestionDetail', { qid }),
    trace: (qid: string, page: number) =>
      post<FeedbackPage<FeedbackReply>>('questionTraceDetail', {
        qid,
        page: String(page),
        rows: '10',
        sort: 'reply_time',
        order: 'asc',
      }),
    reply: (rqid: string, rc: string) => post<Wrote>('replyQuestionConfirm', { rqid, rc }),
    removeQuestion: (qid: string) => post<{ status: 1 }>('delOnlineQuestion', { qid }),
    removeReply: (rid: string) => post<{ status: 1 }>('delQuestionReply', { rid }),
  }
}

export function feedbackMember(options: WireOptions) {
  const send = spring(options)
  return {
    ask: (feedback: string) =>
      send<{ status: 0 | 1; msg: string; question_id: string | null }>(
        home + 'onlineQuestionSubmit',
        new URLSearchParams({ feedback }),
      ),
    list: (page: number) =>
      send<FeedbackPage<FeedbackQuestion>>(
        home + 'myQuestions?' + new URLSearchParams(pageFields(page)),
      ),
    detail: (qid: string) =>
      send<FeedbackDetail>(home + 'questionDetail?' + new URLSearchParams({ qid })),
    follow: (qid: string, rc: string) =>
      send<Wrote>(home + 'followQuestion', new URLSearchParams({ qid, rc })),
  }
}
