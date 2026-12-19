const text=value=>typeof value==="string"?value.trim():"";

// Use the appointment's verified unit and session only. A session by itself
// is not a destination, and another appointment cannot fill a missing value.
export function bookingDestination(record){
 const unit=text(record?.unit),session=text(record?.session);
 return unit?[unit,session].filter(Boolean).join(" ・ "):"";
}

export function bookingHistoryDestination(record,merchant,loadedTenant,byId){
 const owned=record?.slug===merchant&&loadedTenant===merchant?byId.get(record.id):null;
 return bookingDestination(owned)||bookingDestination(record);
}
