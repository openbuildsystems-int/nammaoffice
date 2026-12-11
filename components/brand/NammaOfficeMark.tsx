import Image from 'next/image';

/** The same original logo asset used by the NammaOffice public website. */
export function NammaOfficeMark({light=false,priority=false}:{light?:boolean;priority?:boolean}){
 return <Image src="/images/logo.png" alt="NammaOffice" width={2102} height={358} priority={priority} className="nammaoffice-mark" style={light?{filter:'brightness(0) invert(1)'}:undefined}/>;
}
