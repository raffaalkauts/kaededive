#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
@interface CGVirtualDisplayMode : NSObject
- (instancetype)initWithWidth:(unsigned)w height:(unsigned)h refreshRate:(double)r;
@end
@interface CGVirtualDisplaySettings : NSObject
@property(retain) NSArray *modes;
@property unsigned hiDPI;
@end
@interface CGVirtualDisplayDescriptor : NSObject
@property(retain) dispatch_queue_t queue;
@property(retain) NSString *name;
@property unsigned maxPixelsWide, maxPixelsHigh, productID, vendorID, serialNum;
@property CGSize sizeInMillimeters;
@end
@interface CGVirtualDisplay : NSObject
@property(readonly) unsigned displayID;
- (instancetype)initWithDescriptor:(CGVirtualDisplayDescriptor *)d;
- (BOOL)applySettings:(CGVirtualDisplaySettings *)s;
@end
int main(void) {
  @autoreleasepool {
    CGVirtualDisplayDescriptor *d = [NSClassFromString(@"CGVirtualDisplayDescriptor") new];
    d.queue = dispatch_get_main_queue();
    d.name = @"Second";
    d.maxPixelsWide = 3200; d.maxPixelsHigh = 2400;
    d.sizeInMillimeters = CGSizeMake(530, 400);
    d.productID = 0x1234; d.vendorID = 0x3456; d.serialNum = 1;
    CGVirtualDisplay *v = [[NSClassFromString(@"CGVirtualDisplay") alloc] initWithDescriptor:d];
    CGVirtualDisplaySettings *s = [NSClassFromString(@"CGVirtualDisplaySettings") new];
    s.hiDPI = 1;
    s.modes = @[[[NSClassFromString(@"CGVirtualDisplayMode") alloc] initWithWidth:1600 height:1200 refreshRate:60]];
    BOOL ok = [v applySettings:s];
    printf("applied %d id %u\n", ok, v.displayID); fflush(stdout);
    CGDirectDisplayID ids[8]; uint32_t n = 0;
    sleep(2);
    CGGetActiveDisplayList(8, ids, &n);
    for (uint32_t i = 0; i < n; i++) { CGRect r = CGDisplayBounds(ids[i]); printf("display %u %g %g %g %g\n", ids[i], r.origin.x, r.origin.y, r.size.width, r.size.height); }
    fflush(stdout);
    [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:1500]];
    (void)v;
  }
}
