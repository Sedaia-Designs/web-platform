export const Month = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

export function renderDateString(date: Date) {
    return `${Month[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}
