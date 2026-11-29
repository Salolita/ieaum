export declare const talentTitle = "\u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648";
export declare const talentPath = "/talent/";
export declare const talentLoginPath = "/panel/?next=talent";
export declare const talentChatPrefix = "talchat_";
export type TopicKind = 'course' | 'skill';
export type Topic = {
    id: string;
    title: string;
    category: string;
    kind: TopicKind;
};
export declare const topicGroups: {
    course: {
        id: "basic" | "elective" | "general" | "prep" | "skills" | "specialty";
        title: "انتخابی" | "تخصصی الزامی" | "عمومی و معارف" | "مهارتی و پروژه" | "پایه" | "پیش‌دانشگاهی";
    }[];
    skill: {
        id: "art" | "business" | "content" | "data" | "design" | "engineering" | "health" | "language" | "management" | "personal" | "software";
        title: "برنامه‌نویسی" | "تحلیل داده" | "تولید محتوا" | "زبان" | "سلامت و پزشکی" | "طراحی" | "مدیریت" | "مهارت‌های فردی" | "مهندسی و صنعت" | "موسیقی و هنر" | "کسب‌وکار";
    }[];
};
export declare const talentTopics: Topic[];
export declare const talentTopicsById: Map<string, Topic>;
export declare function normalizeTopic(value: string): string;
export declare function knownTitle(value: string, kind: TopicKind): Topic | undefined;
