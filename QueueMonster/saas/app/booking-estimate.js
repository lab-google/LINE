const twMoney=new Intl.NumberFormat("zh-TW",{maximumFractionDigits:2});

// Only sum prices presented for the selected services. Missing, malformed or
// partial prices are unknown, not zero; explicit free services may be zero.
export function bookingEstimateLabel(items){
 if(!Array.isArray(items)||!items.length)return null;
 let cents=0;
 for(const item of items){
  const raw=item?.price;
  if(typeof raw!=="number"&&typeof raw!=="string")return null;
  const input=String(raw).trim();
  if(!/^\d+(?:\.\d{1,2})?$/.test(input))return null;
  const [amount,fraction=""]=input.split(".");
  cents+=Number(amount)*100+Number(fraction.padEnd(2,"0"));
  if(!Number.isSafeInteger(cents))return null;
 }
 return "NT$ "+twMoney.format(cents/100);
}

export function trialBookingEstimateLabel(record){
 return record?.preview_salon_estimate===true?bookingEstimateLabel(record.selected_items):null;
}
