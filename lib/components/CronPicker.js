import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
/**
 * Human-friendly cron builder for schedule nodes. Internally it always
 * produces the same cron expression stored in the node data. 5-field values
 * (minute precision) are accepted; new selections are written as 6-field cron
 * with seconds precision (秒 分 时 日 月 周).
 */
import { useEffect, useState } from 'react';
const DEFAULT_STATE = {
    frequency: 'daily',
    second: 0,
    minute: 30,
    hour: 7,
    weekday: 1,
    day: 1,
    step: 10,
};
function pad2(n) {
    return String(n).padStart(2, '0');
}
export function buildCron(state) {
    switch (state.frequency) {
        case 'seconds':
            return `*/${state.step} * * * * *`;
        case 'minutes':
            return `0 */${state.step} * * * *`;
        case 'hourly':
            return `${state.second} ${state.minute} * * * *`;
        case 'weekly':
            return `${state.second} ${state.minute} ${state.hour} * * ${state.weekday}`;
        case 'monthly':
            return `${state.second} ${state.minute} ${state.hour} ${state.day} * *`;
        case 'daily':
        default:
            return `${state.second} ${state.minute} ${state.hour} * * *`;
    }
}
/** Parse the simple forms produced by this picker (5 or 6 fields); complex expressions return null. */
export function parseCron(value) {
    const parts = value.trim().split(/\s+/);
    let secRaw = '0';
    let rest;
    if (parts.length === 6) {
        secRaw = parts[0];
        rest = parts.slice(1);
    }
    else if (parts.length === 5) {
        rest = parts;
    }
    else {
        return null;
    }
    const [minRaw, hourRaw, domRaw, monRaw, dowRaw] = rest;
    if (monRaw !== '*')
        return null;
    // Every N seconds: */N * * * * *
    const secStep = /^\*\/(\d+)$/.exec(secRaw);
    if (secStep !== null && minRaw === '*' && hourRaw === '*' && domRaw === '*' && dowRaw === '*') {
        const step = Number(secStep[1]);
        if (step < 1 || step > 59)
            return null;
        return { ...DEFAULT_STATE, frequency: 'seconds', step };
    }
    // Every N minutes: 0 */N * * * * (6-field) or */N * * * * (5-field)
    const minStep = /^\*\/(\d+)$/.exec(minRaw);
    if (minStep !== null && secRaw === '0' && hourRaw === '*' && domRaw === '*' && dowRaw === '*') {
        const step = Number(minStep[1]);
        if (step < 1 || step > 59)
            return null;
        return { ...DEFAULT_STATE, frequency: 'minutes', step };
    }
    if (!/^\d+$/.test(secRaw))
        return null;
    const second = Number(secRaw);
    if (second < 0 || second > 59)
        return null;
    if (!/^\d+$/.test(minRaw))
        return null;
    const minute = Number(minRaw);
    if (minute < 0 || minute > 59)
        return null;
    if (hourRaw === '*' && domRaw === '*' && dowRaw === '*') {
        return { ...DEFAULT_STATE, frequency: 'hourly', second, minute };
    }
    if (!/^\d+$/.test(hourRaw))
        return null;
    const hour = Number(hourRaw);
    if (hour < 0 || hour > 23)
        return null;
    if (domRaw === '*' && dowRaw === '*') {
        return { ...DEFAULT_STATE, frequency: 'daily', second, hour, minute };
    }
    if (domRaw === '*' && /^\d+$/.test(dowRaw)) {
        const raw = Number(dowRaw);
        const weekday = raw === 7 ? 0 : raw;
        if (weekday < 0 || weekday > 6)
            return null;
        return { ...DEFAULT_STATE, frequency: 'weekly', second, hour, minute, weekday };
    }
    if (/^\d+$/.test(domRaw) && dowRaw === '*') {
        const day = Number(domRaw);
        if (day < 1 || day > 31)
            return null;
        return { ...DEFAULT_STATE, frequency: 'monthly', second, hour, minute, day };
    }
    return null;
}
const WEEKDAYS = [
    { value: 1, label: '周一' },
    { value: 2, label: '周二' },
    { value: 3, label: '周三' },
    { value: 4, label: '周四' },
    { value: 5, label: '周五' },
    { value: 6, label: '周六' },
    { value: 0, label: '周日' },
];
const FREQUENCY_OPTIONS = [
    { value: 'seconds', label: '每隔 N 秒' },
    { value: 'minutes', label: '每隔 N 分钟' },
    { value: 'hourly', label: '每小时' },
    { value: 'daily', label: '每天' },
    { value: 'weekly', label: '每周' },
    { value: 'monthly', label: '每月' },
];
function SecondsSelect({ value, onChange }) {
    return (_jsx("select", { className: "wf-node__select nodrag nopan", value: value, onChange: (e) => onChange(Number(e.target.value)), children: Array.from({ length: 60 }, (_, i) => (_jsxs("option", { value: i, children: [i, " \u79D2"] }, i))) }));
}
export function CronPicker({ value, onChange, }) {
    const [state, setState] = useState(() => parseCron(value) ?? DEFAULT_STATE);
    useEffect(() => {
        const parsed = parseCron(value);
        if (parsed !== null && buildCron(parsed) !== buildCron(state)) {
            setState(parsed);
        }
    }, [value, state]);
    // Entering picker mode on an empty value immediately materialises the default
    // selection so the underlying cron expression is never left blank.
    useEffect(() => {
        if (value.trim() === '')
            onChange(buildCron(state));
    }, [value, state, onChange]);
    const update = (next) => {
        const merged = { ...state, ...next };
        setState(merged);
        onChange(buildCron(merged));
    };
    const stop = (event) => {
        event.stopPropagation();
    };
    const timeValue = `${pad2(state.hour)}:${pad2(state.minute)}:${pad2(state.second)}`;
    const showTime = state.frequency === 'daily' || state.frequency === 'weekly' || state.frequency === 'monthly';
    return (_jsxs("div", { className: "wf-cron-picker", onMouseDown: stop, children: [_jsxs("div", { className: "wf-cron-picker__row", children: [_jsxs("label", { className: "wf-cron-picker__control", children: [_jsx("span", { children: "\u9891\u7387" }), _jsx("select", { className: "wf-node__select nodrag nopan", value: state.frequency, onChange: (e) => update({ frequency: e.target.value }), children: FREQUENCY_OPTIONS.map((option) => (_jsx("option", { value: option.value, children: option.label }, option.value))) })] }), state.frequency === 'hourly' && (_jsxs("label", { className: "wf-cron-picker__control", children: [_jsx("span", { children: "\u5206\u949F" }), _jsx("select", { className: "wf-node__select nodrag nopan", value: state.minute, onChange: (e) => update({ minute: Number(e.target.value) }), children: Array.from({ length: 60 }, (_, i) => (_jsxs("option", { value: i, children: [i, " \u5206"] }, i))) })] })), showTime && (_jsxs("label", { className: "wf-cron-picker__control", children: [_jsx("span", { children: "\u65F6\u95F4\uFF08\u65F6:\u5206:\u79D2\uFF09" }), _jsx("input", { className: "wf-node__input nodrag nopan", type: "time", step: 1, value: timeValue, onChange: (e) => {
                                    const [h, m, s] = e.target.value.split(':').map((n) => Number(n));
                                    if (!Number.isFinite(h) || !Number.isFinite(m))
                                        return;
                                    update({
                                        hour: Math.max(0, Math.min(23, h)),
                                        minute: Math.max(0, Math.min(59, m)),
                                        second: Math.max(0, Math.min(59, Number.isFinite(s) ? s : 0)),
                                    });
                                } })] }))] }), (state.frequency === 'seconds' || state.frequency === 'minutes') && (_jsxs("label", { className: "wf-cron-picker__control", children: [_jsx("span", { children: state.frequency === 'seconds' ? '每隔（秒）' : '每隔（分钟）' }), _jsx("input", { className: "wf-node__input nodrag nopan", type: "number", min: 1, max: 59, step: 1, value: state.step, onChange: (e) => {
                            const raw = Number(e.target.value);
                            if (!Number.isFinite(raw))
                                return;
                            update({ step: Math.max(1, Math.min(59, Math.floor(raw))) });
                        } })] })), state.frequency === 'hourly' && (_jsxs("label", { className: "wf-cron-picker__control", children: [_jsx("span", { children: "\u79D2" }), _jsx(SecondsSelect, { value: state.second, onChange: (second) => update({ second }) })] })), state.frequency === 'weekly' && (_jsxs("label", { className: "wf-cron-picker__control", children: [_jsx("span", { children: "\u661F\u671F" }), _jsx("select", { className: "wf-node__select nodrag nopan", value: state.weekday, onChange: (e) => update({ weekday: Number(e.target.value) }), children: WEEKDAYS.map((day) => (_jsx("option", { value: day.value, children: day.label }, day.value))) })] })), state.frequency === 'monthly' && (_jsxs("label", { className: "wf-cron-picker__control", children: [_jsx("span", { children: "\u65E5\u671F" }), _jsx("select", { className: "wf-node__select nodrag nopan", value: state.day, onChange: (e) => update({ day: Number(e.target.value) }), children: Array.from({ length: 31 }, (_, i) => (_jsxs("option", { value: i + 1, children: ["\u6BCF\u6708 ", i + 1, " \u65E5"] }, i + 1))) })] })), _jsxs("div", { className: "wf-cron-picker__preview", children: [_jsx("span", { children: "Cron \u8868\u8FBE\u5F0F" }), _jsx("code", { children: value.trim() === '' ? buildCron(state) : value })] }), parseCron(value) === null && value.trim() !== '' && (_jsx("div", { className: "wf-cron-picker__hint", children: "\u5F53\u524D\u4E3A\u8F83\u590D\u6742\u7684\u81EA\u5B9A\u4E49\u8868\u8FBE\u5F0F\uFF0C\u4FEE\u6539\u4E0A\u9762\u7684\u9009\u62E9\u540E\u5C06\u8986\u76D6\u4E3A\u65B0\u89C4\u5219\u3002" }))] }));
}
